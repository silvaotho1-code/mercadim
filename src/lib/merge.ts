// Junta os dados do aparelho com os da nuvem sem apagar o trabalho de ninguém.
// "snapshot" = como cada registro estava na nuvem na última sincronização.
//   - registro diferente do snapshot  -> foi alterado aqui, precisa subir
//   - está no snapshot e não no aparelho -> foi excluído aqui
//   - está no snapshot e não na nuvem  -> foi excluído em outro aparelho
import type { CashRegister, Product } from '../types';

export interface SnapEntry {
  h: string; // impressão digital do registro
  e?: number; // estoque (só produtos)
}
export type Snapshot = Record<string, SnapEntry>;
type Rec = { id: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;

// Texto estável: chaves em ordem, datas no mesmo formato, sem campos vazios.
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined && o[k] !== null && o[k] !== '' && o[k] !== false)
      .sort()
      .map((k) => `${k}:${stable(o[k])}`)
      .join(',')}}`;
  }
  if (typeof v === 'string' && ISO_DATE.test(v)) return new Date(v).toISOString();
  return JSON.stringify(v);
}

export function fingerprint(v: unknown): string {
  const s = stable(v);
  let a = 5381;
  let b = 52711;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = ((a * 33) ^ c) >>> 0;
    b = ((b * 31) + c) >>> 0;
  }
  return `${s.length}.${a.toString(36)}.${b.toString(36)}`;
}

export const snapEntry = (r: Rec): SnapEntry => {
  const e = (r as unknown as Product).estoque;
  return typeof e === 'number' ? { h: fingerprint(r), e } : { h: fingerprint(r) };
};

export interface MergeResult<T> {
  merged: T[];
  upload: T[]; // o que precisa subir
  remove: string[]; // o que precisa apagar na nuvem
  snapshot: Snapshot; // estado atual da nuvem
}

export function mergeCollection<T extends Rec>(
  local: T[],
  cloud: T[],
  snap: Snapshot,
  opts: {
    combine?: (local: T, cloud: T, base?: SnapEntry) => T;
    skipNew?: (r: T) => boolean;
  } = {},
): MergeResult<T> {
  const cloudById = new Map(cloud.map((r) => [r.id, r]));
  const merged: T[] = [];
  const upload: T[] = [];
  const remove: string[] = [];
  const next: Snapshot = {};
  const seen = new Set<string>();

  for (const l of local) {
    seen.add(l.id);
    const c = cloudById.get(l.id);
    const base = snap[l.id];
    if (c) {
      next[l.id] = snapEntry(c);
      const changedHere = base !== undefined && fingerprint(l) !== base.h;
      const value = changedHere ? (opts.combine ? opts.combine(l, c, base) : l) : c;
      merged.push(value);
      if (fingerprint(value) !== next[l.id].h) upload.push(value);
    } else {
      const unchanged = base !== undefined && fingerprint(l) === base.h;
      if (unchanged) continue; // excluído em outro aparelho
      if (base === undefined && opts.skipNew?.(l)) continue;
      merged.push(l);
      upload.push(l);
    }
  }

  for (const c of cloud) {
    if (seen.has(c.id)) continue;
    next[c.id] = snapEntry(c);
    if (snap[c.id] !== undefined) remove.push(c.id); // excluído neste aparelho
    else merged.push(c); // novo, veio de outro aparelho
  }

  return { merged, upload, remove, snapshot: next };
}

// Estoque: soma as baixas dos dois lados em vez de um sobrescrever o outro.
export function combineProduct(local: Product, cloud: Product, base?: SnapEntry): Product {
  if (base?.e === undefined) return local;
  const delta = local.estoque - base.e;
  return { ...local, estoque: Math.max(0, Number((cloud.estoque + delta).toFixed(3))) };
}

export function cashTotalsOf(c: CashRegister) {
  let pix = 0, dinheiro = 0, cartao = 0, sangrias = 0, suprimentos = 0;
  for (const m of c.movimentacoes) {
    if (m.tipo === 'VENDA') {
      if (m.formaPagamento === 'PIX') pix += m.valor;
      else if (m.formaPagamento === 'DINHEIRO') dinheiro += m.valor;
      else if (m.formaPagamento === 'CARTAO_CREDITO') cartao += m.valor;
    } else if (m.tipo === 'SANGRIA') sangrias += m.valor;
    else if (m.tipo === 'SUPRIMENTO') suprimentos += m.valor;
  }
  const saldoGaveta = c.valorInicial + dinheiro + suprimentos - sangrias;
  return { pix, dinheiro, cartao, sangrias, suprimentos, saldoGaveta };
}

// Caixa: junta as movimentações dos dois lados; caixa fechado continua fechado.
export function combineCash(local: CashRegister, cloud: CashRegister): CashRegister {
  const movs = new Map(cloud.movimentacoes.map((m) => [m.id, m]));
  local.movimentacoes.forEach((m) => movs.set(m.id, m));
  const closed = !local.aberto ? local : !cloud.aberto ? cloud : null;
  const result: CashRegister = {
    ...(closed ?? local),
    movimentacoes: [...movs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
  if (!closed) return result;
  const t = cashTotalsOf(result);
  return {
    ...result,
    totalPix: t.pix,
    totalDinheiro: t.dinheiro,
    totalCartao: t.cartao,
    totalSangrias: t.sangrias,
    totalSuprimentos: t.suprimentos,
    saldoFinalEsperado: t.saldoGaveta,
  };
}
