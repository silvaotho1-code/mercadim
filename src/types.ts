export type UserRole = 'ADMIN' | 'USER' | 'CLIENT';

export type DocType = 'CPF' | 'CNPJ';

export interface User {
  id: string;
  codigo: string;
  role: UserRole;
  docType: DocType;
  documento: string;
  nome: string;
  razaoSocial?: string;
  nomeFantasia?: string;
  telefone: string;
  email: string;
  senha: string;
  foto?: string;
  biometriaAtiva: boolean;
  createdAt: string;
}

export type ProductCategory = 'Assados e Carnes' | 'Acompanhamentos' | 'Sobremesas';
export type SaleUnit = 'UN' | 'KG';

export interface Product {
  id: string;
  codigo: string;
  nome: string;
  descricao: string;
  categoria: ProductCategory;
  unidade: SaleUnit;
  preco: number;
  estoque: number;
  estoqueMinimo: number;
  ativo: boolean;
  foto?: string;
  createdAt: string;
}

export interface CartItem {
  productId: string;
  nome: string;
  unidade: SaleUnit;
  precoUnitario: number;
  quantidade: number;
  foto?: string;
}

export type PaymentMethod = 'PIX' | 'DINHEIRO' | 'CARTAO_CREDITO';

export type OrderStatus =
  | 'AGUARDANDO_COMPROVANTE_PIX'
  | 'EM_SEPARACAO'
  | 'PRONTO_RETIRADA'
  | 'FINALIZADO'
  | 'CANCELADO';

export interface Order {
  id: string;
  numero: string;
  clienteId: string;
  clienteNome: string;
  clienteTelefone: string;
  itens: CartItem[];
  total: number;
  formaPagamento: PaymentMethod;
  status: OrderStatus;
  horarioRetirada: string;
  observacoes: string;
  comprovantePix?: string;
  precisaTroco?: boolean;
  trocoPara?: number;
  valorTrocoCalculado?: number;
  notificacaoClienteLida: boolean;
  notificacaoStaffLida: boolean;
  origem: 'APP' | 'BALCAO';
  createdAt: string;
  updatedAt: string;
}

export interface CashMovement {
  id: string;
  tipo: 'VENDA' | 'SANGRIA' | 'SUPRIMENTO';
  descricao: string;
  valor: number;
  formaPagamento?: PaymentMethod;
  createdAt: string;
}

export interface CashRegister {
  id: string;
  aberto: boolean;
  operadorNome: string;
  valorInicial: number;
  abertoEm: string;
  fechadoEm?: string;
  movimentacoes: CashMovement[];
  totalPix?: number;
  totalDinheiro?: number;
  totalCartao?: number;
  totalSangrias?: number;
  totalSuprimentos?: number;
  saldoFinalEsperado?: number;
}

export interface VisibilityConfig {
  mostrarCadastroClientes: boolean;
  mostrarVendaBalcaoParaUser: boolean;
  mostrarCaixaParaUser: boolean;
  mostrarWhatsAppCliente: boolean;
  mostrarMeusPedidosCliente: boolean;
  mostrarObservacoesPedido: boolean;
}

export interface StoreConfig {
  nomeLoja: string;
  chavePix: string;
  tipoChavePix: string;
  nomeRecebedorPix: string;
  whatsappLoja: string;
  enderecoRetirada: string;
  horarioFuncionamento: string;
  avisoAcompanhamentos: string;
  visibility: VisibilityConfig;
}
