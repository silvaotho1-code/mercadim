// Supabase — Mercadim Assados
// Sincroniza produtos, usuários, pedidos, caixa e config entre notebook e celulares.
// Sem as variáveis VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY, o app usa só o
// aparelho (Modo local). Com elas, usa a nuvem (Online) com o aparelho como cópia.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  CashRegister,
  Order,
  Product,
  StoreConfig,
  User,
} from '../types';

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
  senha: u.senha,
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
  senha: String(r.senha),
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

export const orderToRow = (o: Order) => ({
  id: o.id,
  numero: o.numero,
  cliente_id: o.clienteId,
  cliente_nome: o.clienteNome,
  cliente_telefone: o.clienteTelefone,
  itens: o.itens,
  total: o.total,
  forma_pagamento: o.formaPagamento,
  status: o.status,
  horario_retirada: o.horarioRetirada,
  observacoes: o.observacoes,
  comprovante_pix: o.comprovantePix ?? null,
  precisa_troco: o.precisaTroco ?? false,
  troco_para: o.trocoPara ?? null,
  valor_troco_calculado: o.valorTrocoCalculado ?? null,
  notificacao_cliente_lida: o.notificacaoClienteLida,
  notificacao_staff_lida: o.notificacaoStaffLida,
  origem: o.origem,
  created_at: o.createdAt,
  updated_at: o.updatedAt,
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

export const cashToRow = (c: CashRegister) => ({
  id: c.id,
  aberto: c.aberto,
  operador_nome: c.operadorNome,
  valor_inicial: c.valorInicial,
  aberto_em: c.abertoEm,
  fechado_em: c.fechadoEm ?? null,
  movimentacoes: c.movimentacoes,
  total_pix: c.totalPix ?? null,
  total_dinheiro: c.totalDinheiro ?? null,
  total_cartao: c.totalCartao ?? null,
  total_sangrias: c.totalSangrias ?? null,
  total_suprimentos: c.totalSuprimentos ?? null,
  saldo_final_esperado: c.saldoFinalEsperado ?? null,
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

// ---------------- Leitura da nuvem ----------------

export interface CloudData {
  users: User[];
  products: Product[];
  orders: Order[];
  config: StoreConfig | null;
  cashRegister: CashRegister | null;
  cashHistory: CashRegister[];
}

export async function loadAllFromCloud(): Promise<CloudData> {
  if (!supabase) throw new Error('Supabase não configurado');
  const [u, p, o, cfg, cash] = await Promise.all([
    supabase.from('users').select('*'),
    supabase.from('products').select('*'),
    supabase.from('orders').select('*').order('created_at', { ascending: false }),
    supabase.from('store_config').select('*').eq('id', 'main').maybeSingle(),
    supabase.from('cash_registers').select('*').order('aberto_em', { ascending: false }),
  ]);
  for (const res of [u, p, o, cfg, cash]) {
    if (res.error) throw res.error;
  }
  const registers = (cash.data ?? []).map((r) => cashFromRow(r as Record<string, unknown>));
  const open = registers.find((r) => r.aberto) ?? null;
  const history = registers
    .filter((r) => !r.aberto)
    .sort((a, b) => (b.fechadoEm ?? '').localeCompare(a.fechadoEm ?? ''));
  return {
    users: (u.data ?? []).map((r) => userFromRow(r as Record<string, unknown>)),
    products: (p.data ?? []).map((r) => productFromRow(r as Record<string, unknown>)),
    orders: (o.data ?? []).map((r) => orderFromRow(r as Record<string, unknown>)),
    config: cfg.data ? (cfg.data.data as StoreConfig) : null,
    cashRegister: open,
    cashHistory: history,
  };
}

// ---------------- Escrita na nuvem ----------------

// Sobe a coleção inteira e apaga da nuvem o que não existe mais no aparelho.
// (Coleções pequenas — 19 produtos, poucos usuários/pedidos — então é rápido.)
async function syncTable<T extends { id: string }>(
  table: string,
  rows: T[],
  toRow: (r: T) => Record<string, unknown>,
): Promise<void> {
  if (!supabase) return;
  const mapped = rows.map(toRow);
  if (mapped.length > 0) {
    const { error } = await supabase.from(table).upsert(mapped, { onConflict: 'id' });
    if (error) throw error;
  }
  const ids = rows.map((r) => r.id);
  const { data, error: selErr } = await supabase.from(table).select('id');
  if (selErr) throw selErr;
  const stale = (data ?? []).map((r) => r.id as string).filter((id) => !ids.includes(id));
  if (stale.length > 0) {
    const { error } = await supabase.from(table).delete().in('id', stale);
    if (error) throw error;
  }
}

export async function syncUsersToCloud(users: User[]): Promise<void> {
  await syncTable('users', users, userToRow);
}

export async function syncProductsToCloud(products: Product[]): Promise<void> {
  await syncTable('products', products, productToRow);
}

export async function syncOrdersToCloud(orders: Order[]): Promise<void> {
  await syncTable('orders', orders, orderToRow);
}

export async function syncCashToCloud(
  cashRegister: CashRegister | null,
  cashHistory: CashRegister[],
): Promise<void> {
  const all = [...(cashRegister ? [cashRegister] : []), ...cashHistory];
  await syncTable('cash_registers', all, cashToRow);
}

export async function syncConfigToCloud(config: StoreConfig): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase
    .from('store_config')
    .upsert({ id: 'main', data: config }, { onConflict: 'id' });
  if (error) throw error;
}

// Primeira vez com a nuvem vazia: sobe os dados iniciais do aparelho.
export async function seedCloud(
  users: User[],
  products: Product[],
  config: StoreConfig,
): Promise<void> {
  await Promise.all([
    syncUsersToCloud(users),
    syncProductsToCloud(products),
    syncConfigToCloud(config),
  ]);
}
