// Supabase — Mercadim Assados
// Login pelo Supabase Auth. Permissões, preço, estoque e caixa são controlados no banco
// (ver supabase/schema.sql). O app precisa de internet.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { CashRegister, Order, Product, StoreConfig, User } from '../types';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isCloudConfigured = Boolean(url && anonKey);

export const supabase: SupabaseClient | null = isCloudConfigured
  ? createClient(url as string, anonKey as string)
  : null;

// ---------------- Mapeamento TS (camelCase) <-> banco (snake_case) ----------------

export const userToRow = (u: User) => ({
  id: u.id,
  codigo: u.codigo,
  role: u.role,
  doc_type: u.docType,
  documento: u.documento,
  nome: u.nome,
  razao_social: u.razaoSocial ?? null,
  nome_fantasia: u.nomeFantasia ?? null,
  telefone: u.telefone,
  email: u.email,
  foto: u.foto ?? null,
  biometria_ativa: u.biometriaAtiva,
  created_at: u.createdAt,
});

export const userFromRow = (r: Record<string, unknown>): User => ({
  id: String(r.id),
  codigo: String(r.codigo),
  role: r.role as User['role'],
  docType: r.doc_type as User['docType'],
  documento: String(r.documento ?? ''),
  nome: String(r.nome),
  razaoSocial: (r.razao_social as string) || undefined,
  nomeFantasia: (r.nome_fantasia as string) || undefined,
  telefone: String(r.telefone ?? ''),
  email: String(r.email),
  senha: '',
  foto: (r.foto as string) || undefined,
  biometriaAtiva: Boolean(r.biometria_ativa),
  createdAt: String(r.created_at),
});

export const productToRow = (p: Product) => ({
  id: p.id,
  codigo: p.codigo,
  nome: p.nome,
  descricao: p.descricao,
  categoria: p.categoria,
  unidade: p.unidade,
  preco: p.preco,
  estoque: p.estoque,
  estoque_minimo: p.estoqueMinimo,
  ativo: p.ativo,
  foto: p.foto ?? null,
  created_at: p.createdAt,
});

export const productFromRow = (r: Record<string, unknown>): Product => ({
  id: String(r.id),
  codigo: String(r.codigo),
  nome: String(r.nome),
  descricao: String(r.descricao ?? ''),
  categoria: r.categoria as Product['categoria'],
  unidade: r.unidade as Product['unidade'],
  preco: Number(r.preco),
  estoque: Number(r.estoque),
  estoqueMinimo: Number(r.estoque_minimo),
  ativo: Boolean(r.ativo),
  foto: (r.foto as string) || undefined,
  createdAt: String(r.created_at),
});

export const orderFromRow = (r: Record<string, unknown>): Order => ({
  id: String(r.id),
  numero: String(r.numero),
  clienteId: String(r.cliente_id),
  clienteNome: String(r.cliente_nome),
  clienteTelefone: String(r.cliente_telefone ?? ''),
  itens: (r.itens as Order['itens']) ?? [],
  total: Number(r.total),
  formaPagamento: r.forma_pagamento as Order['formaPagamento'],
  status: r.status as Order['status'],
  horarioRetirada: String(r.horario_retirada ?? ''),
  observacoes: String(r.observacoes ?? ''),
  comprovantePix: (r.comprovante_pix as string) || undefined,
  precisaTroco: Boolean(r.precisa_troco),
  trocoPara: (r.troco_para as number) ?? undefined,
  valorTrocoCalculado: (r.valor_troco_calculado as number) ?? undefined,
  notificacaoClienteLida: Boolean(r.notificacao_cliente_lida),
  notificacaoStaffLida: Boolean(r.notificacao_staff_lida),
  origem: r.origem as Order['origem'],
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at),
});

export const cashFromRow = (r: Record<string, unknown>): CashRegister => ({
  id: String(r.id),
  aberto: Boolean(r.aberto),
  operadorNome: String(r.operador_nome),
  valorInicial: Number(r.valor_inicial),
  abertoEm: String(r.aberto_em),
  fechadoEm: (r.fechado_em as string) || undefined,
  movimentacoes: (r.movimentacoes as CashRegister['movimentacoes']) ?? [],
  totalPix: (r.total_pix as number) ?? undefined,
  totalDinheiro: (r.total_dinheiro as number) ?? undefined,
  totalCartao: (r.total_cartao as number) ?? undefined,
  totalSangrias: (r.total_sangrias as number) ?? undefined,
  totalSuprimentos: (r.total_suprimentos as number) ?? undefined,
  saldoFinalEsperado: (r.saldo_final_esperado as number) ?? undefined,
});

// ---------------- Leitura ----------------

const db = () => {
  if (!supabase) throw new Error('Supabase não configurado');
  return supabase;
};

const check = <R extends { error: { message: string } | null }>(res: R): R => {
  if (res.error) throw new Error(res.error.message);
  return res;
};

type Row = Record<string, unknown>;

const categoryRank = (p: Product) =>
  ['Assados e Carnes', 'Acompanhamentos', 'Sobremesas'].indexOf(p.categoria);

// O banco só devolve o que o perfil de quem está logado pode ver.
export async function loadAll() {
  const [u, p, o, cfg, cash] = await Promise.all([
    db().from('users').select('*').order('codigo'),
    db().from('products').select('*').order('codigo'),
    db().from('orders').select('*').order('created_at', { ascending: false }).limit(300),
    db().from('store_config').select('*').eq('id', 'main').maybeSingle(),
    db().from('cash_registers').select('*').order('aberto_em', { ascending: false }).limit(60),
  ]);
  [u, p, o, cfg, cash].forEach(check);
  const registers = ((cash.data ?? []) as Row[]).map(cashFromRow);
  return {
    users: ((u.data ?? []) as Row[]).map(userFromRow),
    // Cardápio na ordem: Assados, Acompanhamentos, Sobremesas.
    products: ((p.data ?? []) as Row[])
      .map(productFromRow)
      .sort((a, b) => categoryRank(a) - categoryRank(b) || a.codigo.localeCompare(b.codigo)),
    orders: ((o.data ?? []) as Row[]).map(orderFromRow),
    config: cfg.data ? ((cfg.data as Row).data as StoreConfig) : null,
    cashRegister: registers.find((r) => r.aberto) ?? null,
    cashHistory: registers
      .filter((r) => !r.aberto)
      .sort((a, b) => (b.fechadoEm ?? '').localeCompare(a.fechadoEm ?? '')),
  };
}

// ---------------- Escrita ----------------

export const rpc = async (fn: string, args: Record<string, unknown> = {}) =>
  check(await db().rpc(fn, args)).data as unknown;

export const saveProductRows = async (list: Product[]) => {
  check(await db().from('products').upsert(list.map(productToRow), { onConflict: 'id' }));
};

export const deleteProductRow = async (id: string) => {
  check(await db().from('products').delete().eq('id', id));
};

export const updateUserRow = async (id: string, patch: Row) => {
  check(await db().from('users').update(patch).eq('id', id));
};

export const saveConfigRow = async (config: StoreConfig) => {
  check(await db().from('store_config').upsert({ id: 'main', data: config }, { onConflict: 'id' }));
};
