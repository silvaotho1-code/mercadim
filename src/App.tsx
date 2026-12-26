import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Barcode,
  Bell,
  CheckCircle2,
  Flame,
  ClipboardList,
  CreditCard,
  DollarSign,
  Edit3,
  Eye,
  EyeOff,
  LogOut,
  MessageCircle,
  Minus,
  Package,
  Plus,
  QrCode,
  Settings,
  ShoppingCart,
  Store,
  Trash2,
  Upload,
  Users,
  Wallet,
  X,
  AlertTriangle,
  History,
  ArrowDownCircle,
  ArrowUpCircle,
} from 'lucide-react';
import {
  CartItem,
  CashRegister,
  DocType,
  Order,
  OrderStatus,
  PaymentMethod,
  Product,
  ProductCategory,
  SaleUnit,
  StoreConfig,
  User,
  UserRole,
} from './types';
import { INITIAL_CONFIG, INITIAL_PRODUCTS } from './data/seed';
import {
  deleteProductRow,
  isCloudConfigured,
  loadAll,
  rpc,
  saveConfigRow,
  saveProductRows,
  supabase,
  updateUserRow,
} from './lib/supabase';
import { compressImage } from './lib/image';

// Versões antigas guardavam cadastros (com senhas) no aparelho: apaga.
[
  'mercadinho_users_v1', 'mercadinho_products_v1', 'mercadinho_orders_v1', 'mercadim_config_v2',
  'mercadinho_cash_v1', 'mercadinho_cash_history_v1', 'mercadinho_session_v1', 'mercadim_sync_snapshot_v1',
].forEach((k) => {
  try {
    localStorage.removeItem(k);
  } catch {
    /* sem armazenamento */
  }
});

const newId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const authMessage = (msg: string) => {
  if (/database error/i.test(msg)) return 'Não foi possível cadastrar. Confira o código.';
  if (/invalid login/i.test(msg)) return 'E-mail ou senha incorretos.';
  if (/already registered|already exists/i.test(msg)) return 'Esse e-mail já tem cadastro.';
  if (/password/i.test(msg)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (/not confirmed/i.test(msg)) return 'E-mail ainda não confirmado.';
  if (/rate limit/i.test(msg)) return 'Muitas tentativas. Aguarde um pouco.';
  if (/fetch|network/i.test(msg)) return 'Sem conexão com a internet.';
  return msg;
};

const formatBRL = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const formatDoc = (value: string, type: DocType) => {
  const digits = value.replace(/\D/g, '');
  if (type === 'CPF') {
    return digits
      .slice(0, 11)
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  }
  return digits
    .slice(0, 14)
    .replace(/(\d{2})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1/$2')
    .replace(/(\d{4})(\d{1,2})$/, '$1-$2');
};

const formatPhone = (value: string) => {
  const d = value.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 10) {
    return d.replace(/(\d{2})(\d)/, '($1) $2').replace(/(\d{4})(\d)/, '$1-$2');
  }
  return d.replace(/(\d{2})(\d)/, '($1) $2').replace(/(\d{5})(\d)/, '$1-$2');
};

// Código automático: pega o ÚLTIMO (maior número) com esse prefixo e soma 1.
// Nunca repete, mesmo se apagar um cadastro. Ex.: último ASS-009 -> próximo ASS-010.
const genCode = (prefix: string, list: { codigo: string }[], pad = 4) => {
  let max = 0;
  for (const item of list) {
    const m = item.codigo.match(new RegExp(`^${prefix}-(\\d+)$`));
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `${prefix}-${String(max + 1).padStart(pad, '0')}`;
};

// Prefixo do produto pela categoria (mesmo modelo dos que já existem).
const categoryPrefix = (categoria: ProductCategory): string => {
  if (categoria === 'Assados e Carnes') return 'ASS';
  if (categoria === 'Acompanhamentos') return 'ACO';
  return 'SOB';
};

const STATUS_LABEL: Record<OrderStatus, string> = {
  AGUARDANDO_COMPROVANTE_PIX: 'Aguardando Comprovante PIX',
  EM_SEPARACAO: 'Em Separação',
  PRONTO_RETIRADA: 'Pronto para Retirada',
  FINALIZADO: 'Retirado / Finalizado',
  CANCELADO: 'Cancelado',
};

const STATUS_BADGE: Record<OrderStatus, string> = {
  AGUARDANDO_COMPROVANTE_PIX: 'bg-[#2A1E14] text-[#FFB347]',
  EM_SEPARACAO: 'bg-blue-100 text-blue-800',
  PRONTO_RETIRADA: 'bg-emerald-100 text-emerald-800',
  FINALIZADO: 'bg-[#262626] text-[#D4D4D4]',
  CANCELADO: 'bg-red-100 text-red-700',
};

export default function App() {
  const [users, setUsers] = useState<User[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [config, setConfig] = useState<StoreConfig>(INITIAL_CONFIG);
  const [cashRegister, setCashRegister] = useState<CashRegister | null>(null);
  const [cashHistory, setCashHistory] = useState<CashRegister[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionChecked, setSessionChecked] = useState(!isCloudConfigured);
  const [loaded, setLoaded] = useState(false);
  const [online, setOnline] = useState(true);
  const currentUser = users.find((u) => u.id === sessionId) ?? null;

  const requestSeq = useRef(0);
  const pendingConfig = useRef<number | null>(null);
  const seeded = useRef(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSessionId(data.session?.user.id ?? null);
      setSessionChecked(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setSessionId(session?.user.id ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const refresh = useCallback(async () => {
    if (!sessionId) return;
    const seq = ++requestSeq.current;
    try {
      const d = await loadAll();
      if (seq !== requestSeq.current) return; // chegou depois de um pedido mais novo
      setUsers(d.users);
      setProducts(d.products);
      setOrders(d.orders);
      if (d.config && pendingConfig.current === null) setConfig(d.config);
      setCashRegister(d.cashRegister);
      setCashHistory(d.cashHistory);
      setOnline(true);
      setLoaded(true);
      // Banco novo, sem produtos: o Administrador carrega o cardápio inicial.
      const isFirstAdmin = d.users.some((u) => u.id === sessionId && u.role === 'ADMIN');
      if (isFirstAdmin && d.products.length === 0 && !seeded.current) {
        seeded.current = true;
        await saveProductRows(INITIAL_PRODUCTS);
        if (!d.config) await saveConfigRow(INITIAL_CONFIG);
      }
    } catch (err) {
      console.error(err);
      setOnline(false);
    }
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId) {
      requestSeq.current++;
      setLoaded(false);
      setUsers([]);
      setOrders([]);
      setCashRegister(null);
      setCashHistory([]);
      return;
    }
    refresh();
    const timer = setInterval(refresh, 15000);
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [sessionId, refresh]);

  // Toast
  const [toast, setToast] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  // Executa uma ação no banco, mostra o erro (se houver) e recarrega a tela.
  const busy = useRef(false);
  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    try {
      await action();
      return true;
    } catch (err) {
      showToast(authMessage((err as Error).message));
      return false;
    } finally {
      busy.current = false;
      await refresh();
    }
  };

  // Configurações: mostra na hora e grava quando parar de digitar.
  const updateConfig = (next: StoreConfig) => {
    setConfig(next);
    if (pendingConfig.current !== null) window.clearTimeout(pendingConfig.current);
    pendingConfig.current = window.setTimeout(async () => {
      try {
        await saveConfigRow(next);
      } catch (err) {
        showToast(authMessage((err as Error).message));
      }
      pendingConfig.current = null;
    }, 800);
  };

  // Auth UI — telas separadas: abertura (Cadastre / Entre),
  // escolha de perfil no cadastro e formulário por perfil.
  const [authScreen, setAuthScreen] = useState<
    'WELCOME' | 'LOGIN' | 'REGISTER_FORM'
  >('WELCOME');
  const [loginInput, setLoginInput] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [regForm, setRegForm] = useState<{
    role: UserRole;
    docType: DocType;
    documento: string;
    nome: string;
    razaoSocial: string;
    nomeFantasia: string;
    telefone: string;
    email: string;
    senha: string;
    foto: string;
    biometriaAtiva: boolean;
  }>({
    role: 'CLIENT',
    docType: 'CPF',
    documento: '',
    nome: '',
    razaoSocial: '',
    nomeFantasia: '',
    telefone: '',
    email: '',
    senha: '',
    foto: '',
    biometriaAtiva: false,
  });

  // Códigos de cadastro (o banco só entrega para o Administrador)
  const [codigoConvite, setCodigoConvite] = useState('');
  const [invites, setInvites] = useState<{ code: string; role: UserRole }[]>([]);

  // Navigation tabs
  const [activeTab, setActiveTab] = useState<
    'LOJA' | 'MEUS_PEDIDOS' | 'PEDIDOS' | 'BALCAO' | 'CAIXA' | 'PRODUTOS' | 'USUARIOS' | 'CONFIG'
  >('LOJA');

  // Client catalog & cart
  const [categoryFilter, setCategoryFilter] = useState<ProductCategory | 'TODOS'>('TODOS');
  const [qtyInputs, setQtyInputs] = useState<Record<string, string>>({});
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutPayment, setCheckoutPayment] = useState<PaymentMethod>('PIX');
  const [pickupTime, setPickupTime] = useState('Imediato');
  const [orderObs, setOrderObs] = useState('');
  const [needChange, setNeedChange] = useState(false);
  const [changeFor, setChangeFor] = useState('');

  // Bell notifications modal
  const [bellOpen, setBellOpen] = useState(false);

  // Admin Product Modal
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [prodForm, setProdForm] = useState({
    nome: '',
    descricao: '',
    categoria: 'Assados e Carnes' as ProductCategory,
    unidade: 'UN' as SaleUnit,
    preco: '',
    estoque: '',
    estoqueMinimo: '3',
    ativo: true,
    foto: '',
  });

  // Admin User Modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [userForm, setUserForm] = useState({
    role: 'CLIENT' as UserRole,
    docType: 'CPF' as DocType,
    documento: '',
    nome: '',
    razaoSocial: '',
    nomeFantasia: '',
    telefone: '',
    email: '',
    senha: '',
    foto: '',
    biometriaAtiva: false,
  });

  // PDV / Balcão
  const [pdvCart, setPdvCart] = useState<CartItem[]>([]);
  const [pdvBarcode, setPdvBarcode] = useState('');
  const [pdvBarcodeMsg, setPdvBarcodeMsg] = useState<string | null>(null);
  const [pdvSearch, setPdvSearch] = useState('');
  const [pdvPayment, setPdvPayment] = useState<PaymentMethod>('DINHEIRO');
  const [pdvOpenAmount, setPdvOpenAmount] = useState('');
  const [cashMoveType, setCashMoveType] = useState<'SANGRIA' | 'SUPRIMENTO'>('SANGRIA');
  const [cashMoveValue, setCashMoveValue] = useState('');
  const [cashMoveDesc, setCashMoveDesc] = useState('');

  // Ao entrar em Venda no Balcão com o caixa fechado, o valor inicial já vem
  // preenchido com o último fechamento do caixa (o dinheiro que ficou na gaveta).
  useEffect(() => {
    if (activeTab === 'BALCAO' && !cashRegister && !pdvOpenAmount) {
      const last = cashHistory[0];
      if (last && last.saldoFinalEsperado != null) {
        setPdvOpenAmount(last.saldoFinalEsperado.toFixed(2));
      }
    }
  }, [activeTab, cashRegister, cashHistory, pdvOpenAmount]);

  // Change input for Staff in orders
  const [trocoInputs, setTrocoInputs] = useState<Record<string, string>>({});

  // Set default tab on login
  useEffect(() => {
    if (!currentUser) return;
    if (currentUser.role === 'CLIENT') {
      setActiveTab('LOJA');
    } else if (currentUser.role === 'USER') {
      setActiveTab('PEDIDOS');
    } else {
      setActiveTab('PEDIDOS');
    }
  }, [currentUser?.id]);

  // Derived unread notifications
  const staffUnreadCount = useMemo(() => {
    return orders.filter(
      (o) =>
        o.origem === 'APP' &&
        (o.status === 'EM_SEPARACAO' ||
          (o.status === 'AGUARDANDO_COMPROVANTE_PIX' && !!o.comprovantePix) ||
          (o.formaPagamento === 'DINHEIRO' && o.precisaTroco)) &&
        !o.notificacaoStaffLida
    ).length;
  }, [orders]);

  const clientUnreadCount = useMemo(() => {
    if (!currentUser) return 0;
    return orders.filter(
      (o) => o.clienteId === currentUser.id && !o.notificacaoClienteLida
    ).length;
  }, [orders, currentUser]);

  const lowStockProducts = useMemo(
    () => products.filter((p) => p.ativo && p.estoque <= p.estoqueMinimo),
    [products]
  );

  // Handlers: File to base64
  const handleImageUpload = (file: File | undefined, cb: (b64: string) => void) => {
    if (!file) return;
    compressImage(file)
      .then(cb)
      .catch(() => showToast('Não foi possível ler essa imagem.'));
  };

  // Auth (Supabase). Cadastro é de Cliente; só pode existir um Administrador.
  const [canCreateAdmin, setCanCreateAdmin] = useState(false);
  useEffect(() => {
    if (sessionId || !isCloudConfigured) return;
    setCanCreateAdmin(false);
    setRegForm((f) => ({ ...f, role: 'CLIENT' }));
    rpc('has_admin')
      .then((exists) => setCanCreateAdmin(exists === false))
      .catch(() => {});
  }, [sessionId, authScreen]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    const { error } = await supabase.auth.signInWithPassword({
      email: loginInput.trim(),
      password: loginPass,
    });
    if (error) {
      showToast(authMessage(error.message));
      return;
    }
    setLoginPass('');
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    if (!regForm.nome.trim() || !regForm.documento.trim() || !regForm.email.trim()) {
      showToast('Preencha nome, documento e e-mail.');
      return;
    }
    if (regForm.role === 'ADMIN' && !canCreateAdmin) {
      showToast('Já existe um Administrador.');
      return;
    }
    if (regForm.senha.length < 6) {
      showToast('A senha precisa ter pelo menos 6 caracteres.');
      return;
    }
    if (regForm.role !== 'ADMIN') {
      if (!codigoConvite.trim()) {
        showToast('Digite o código fornecido pelo Administrador.');
        return;
      }
      const { data: valido, error: erroCodigo } = await supabase.rpc('check_invite', {
        p_code: codigoConvite,
        p_role: regForm.role,
      });
      if (erroCodigo) {
        showToast(authMessage(erroCodigo.message));
        return;
      }
      if (!valido) {
        showToast('Código inválido ou já usado.');
        return;
      }
    }
    const { data, error } = await supabase.auth.signUp({
      email: regForm.email.trim(),
      password: regForm.senha,
      options: {
        data: {
          role: regForm.role,
          codigoConvite: regForm.role === 'ADMIN' ? '' : codigoConvite,
          nome: regForm.nome.trim(),
          documento: regForm.documento,
          docType: regForm.docType,
          razaoSocial: regForm.docType === 'CNPJ' ? regForm.razaoSocial : '',
          nomeFantasia: regForm.docType === 'CNPJ' ? regForm.nomeFantasia : '',
          telefone: regForm.telefone,
        },
      },
    });
    if (error) {
      showToast(authMessage(error.message));
      return;
    }
    if (!data.session) {
      showToast('Cadastro criado. Confirme o e-mail para entrar.');
      return;
    }
    if (regForm.foto) {
      await updateUserRow(data.session.user.id, { foto: regForm.foto }).catch(() => {});
    }
    setRegForm((f) => ({ ...f, senha: '', foto: '' }));
    setCodigoConvite('');
    showToast('Cadastro criado!');
  };

  const handleLogout = async () => {
    await supabase?.auth.signOut();
    setSessionId(null);
    setCart([]);
    setPdvCart([]);
    setAuthScreen('WELCOME');
  };

  const loadInvites = async () => {
    if (!supabase) return;
    const { data } = await supabase
      .from('invites')
      .select('code, role')
      .is('used_by', null)
      .order('created_at', { ascending: false });
    setInvites((data ?? []) as { code: string; role: UserRole }[]);
  };
  useEffect(() => {
    if (activeTab === 'USUARIOS' && sessionId) loadInvites();
  }, [activeTab, sessionId, users.length]);

  // Cart
  const addToCart = (product: Product) => {
    const raw = qtyInputs[product.id];
    const qty = product.unidade === 'KG' ? parseFloat((raw || '0.5').replace(',', '.')) : parseInt(raw || '1', 10);
    if (isNaN(qty) || qty <= 0) {
      showToast('Informe uma quantidade válida.');
      return;
    }
    const existing = cart.find((c) => c.productId === product.id);
    const totalWanted = (existing?.quantidade || 0) + qty;
    if (totalWanted > product.estoque) {
      showToast(
        `Estoque insuficiente! O máximo disponível para ${product.nome} é ${product.estoque} ${product.unidade === 'KG' ? 'kg' : 'un'}.`
      );
      return;
    }
    if (existing) {
      setCart((prev) =>
        prev.map((c) =>
          c.productId === product.id ? { ...c, quantidade: Number((c.quantidade + qty).toFixed(3)) } : c
        )
      );
    } else {
      setCart((prev) => [
        ...prev,
        {
          productId: product.id,
          nome: product.nome,
          unidade: product.unidade,
          precoUnitario: product.preco,
          quantidade: Number(qty.toFixed(3)),
          foto: product.foto,
        },
      ]);
    }
    showToast(`${product.nome} adicionado ao carrinho!`);
  };

  const cartTotal = useMemo(
    () => cart.reduce((acc, item) => acc + item.precoUnitario * item.quantidade, 0),
    [cart]
  );

  const orderId = useRef(newId('ord'));
  const finalizeOrder = async () => {
    if (!currentUser || cart.length === 0) return;
    const changeForNum = needChange ? parseFloat(changeFor.replace(',', '.')) || 0 : 0;
    let num = '';
    const ok = await run(async () => {
      num = (await rpc('create_order', {
        p_id: orderId.current,
        p_itens: cart.map((c) => ({ productId: c.productId, quantidade: c.quantidade })),
        p_pagamento: checkoutPayment,
        p_horario: pickupTime,
        p_obs: orderObs,
        p_precisa_troco: checkoutPayment === 'DINHEIRO' && needChange,
        p_troco_para: needChange ? changeForNum : null,
      })) as string;
    });
    if (!ok) return;
    orderId.current = newId('ord');
    setCart([]);
    setOrderObs('');
    setNeedChange(false);
    setChangeFor('');
    setCartOpen(false);
    setActiveTab('MEUS_PEDIDOS');
    showToast(
      checkoutPayment === 'PIX'
        ? `Pedido ${num} criado! Envie o comprovante PIX.`
        : `Pedido ${num} enviado para separação!`
    );
  };

  const attachPixReceipt = async (id: string, b64: string) => {
    if (await run(() => rpc('attach_receipt', { p_order_id: id, p_data: b64 })))
      showToast('Comprovante enviado! Aguarde a loja confirmar o pagamento.');
  };

  const updateOrderStatus = async (id: string, status: OrderStatus) => {
    if (await run(() => rpc('set_order_status', { p_order_id: id, p_status: status })))
      showToast(`Pedido atualizado: ${STATUS_LABEL[status]}`);
  };

  const setOrderChangeValue = async (id: string) => {
    const val = parseFloat((trocoInputs[id] || '0').replace(',', '.'));
    if (isNaN(val) || val < 0) {
      showToast('Informe um valor de troco válido.');
      return;
    }
    if (await run(() => rpc('set_order_change', { p_order_id: id, p_valor: val })))
      showToast('Valor do troco enviado para o cliente!');
  };

  // Admin Product CRUD
  const openNewProduct = () => {
    setEditingProductId(null);
    setProdForm({
      nome: '',
      descricao: '',
      categoria: 'Assados e Carnes',
      unidade: 'UN',
      preco: '',
      estoque: '',
      estoqueMinimo: '3',
      ativo: true,
      foto: '',
    });
    setProductModalOpen(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingProductId(p.id);
    setProdForm({
      nome: p.nome,
      descricao: p.descricao,
      categoria: p.categoria,
      unidade: p.unidade,
      preco: String(p.preco),
      estoque: String(p.estoque),
      estoqueMinimo: String(p.estoqueMinimo),
      ativo: p.ativo,
      foto: p.foto || '',
    });
    setProductModalOpen(true);
  };

  const saveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodForm.nome.trim() || !prodForm.preco) return;
    const data = {
      nome: prodForm.nome,
      descricao: prodForm.descricao,
      categoria: prodForm.categoria,
      unidade: prodForm.unidade,
      preco: parseFloat(prodForm.preco.replace(',', '.')) || 0,
      estoque: parseFloat(prodForm.estoque.replace(',', '.')) || 0,
      estoqueMinimo: parseFloat(prodForm.estoqueMinimo.replace(',', '.')) || 0,
      ativo: prodForm.ativo,
      foto: prodForm.foto || undefined,
    };
    const current = products.find((p) => p.id === editingProductId);
    const row: Product = current
      ? { ...current, ...data }
      : {
          id: newId('p'),
          codigo: genCode(categoryPrefix(prodForm.categoria), products, 3),
          ...data,
          createdAt: new Date().toISOString(),
        };
    if (!(await run(() => saveProductRows([row])))) return;
    showToast(current ? 'Produto atualizado!' : 'Produto cadastrado!');
    setProductModalOpen(false);
  };

  const deleteProduct = async (p: Product) => {
    if (!window.confirm(`Tem certeza que deseja excluir "${p.nome}"?`)) return;
    if (await run(() => deleteProductRow(p.id))) showToast('Produto excluído.');
  };

  const toggleProduct = (p: Product) => run(() => saveProductRows([{ ...p, ativo: !p.ativo }]));

  // Admin User CRUD
  const openEditUser = (u: User) => {
    setEditingUserId(u.id);
    setUserForm({
      role: u.role,
      docType: u.docType,
      documento: u.documento,
      nome: u.nome,
      razaoSocial: u.razaoSocial || '',
      nomeFantasia: u.nomeFantasia || '',
      telefone: u.telefone,
      email: u.email,
      senha: '',
      foto: u.foto || '',
      biometriaAtiva: u.biometriaAtiva,
    });
    setUserModalOpen(true);
  };

  const saveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUserId) return;
    const id = editingUserId;
    const ok = await run(() =>
      updateUserRow(id, {
        role: userForm.role,
        doc_type: userForm.docType,
        documento: userForm.documento,
        nome: userForm.nome,
        telefone: userForm.telefone,
      })
    );
    if (!ok) return;
    showToast('Cadastro atualizado!');
    setUserModalOpen(false);
  };

  const deleteUser = async (u: User) => {
    if (u.id === currentUser?.id) {
      showToast('Você não pode excluir o usuário logado.');
      return;
    }
    if (!window.confirm(`Tem certeza que deseja excluir "${u.nome}"?`)) return;
    if (await run(() => rpc('delete_account', { p_id: u.id }))) showToast('Cadastro excluído.');
  };

  // Cash Register (Balcão & Caixa)
  const openCashRegister = async () => {
    const val = parseFloat((pdvOpenAmount || '0').replace(',', '.'));
    if (isNaN(val) || val < 0) {
      showToast('Informe um valor inicial válido.');
      return;
    }
    if (!(await run(() => rpc('open_cash', { p_valor: val })))) return;
    setPdvOpenAmount('');
    showToast(`Caixa aberto com ${formatBRL(val)}!`);
  };

  const addCashMovement = async () => {
    if (!cashRegister) return;
    const val = parseFloat(cashMoveValue.replace(',', '.'));
    if (isNaN(val) || val <= 0) {
      showToast('Informe um valor válido.');
      return;
    }
    const ok = await run(() =>
      rpc('cash_move', {
        p_tipo: cashMoveType,
        p_valor: val,
        p_desc: cashMoveDesc || (cashMoveType === 'SANGRIA' ? 'Retirada de caixa' : 'Reforço de caixa'),
      })
    );
    if (!ok) return;
    setCashMoveValue('');
    setCashMoveDesc('');
    showToast(`${cashMoveType === 'SANGRIA' ? 'Sangria' : 'Suprimento'} registrado!`);
  };

  // Balcão: adiciona produto à comanda (usado pelo grid e pelo código de barras)
  const addPdvProduct = (p: Product) => {
    const existing = pdvCart.find((c) => c.productId === p.id);
    const step = p.unidade === 'KG' ? 0.5 : 1;
    if ((existing?.quantidade || 0) + step > p.estoque) {
      showToast(`Estoque máximo de ${p.nome}: ${p.estoque}`);
      return;
    }
    if (existing) {
      setPdvCart((prev) =>
        prev.map((c) =>
          c.productId === p.id
            ? { ...c, quantidade: Number((c.quantidade + step).toFixed(3)) }
            : c
        )
      );
    } else {
      setPdvCart((prev) => [
        ...prev,
        {
          productId: p.id,
          nome: p.nome,
          unidade: p.unidade,
          precoUnitario: p.preco,
          quantidade: step,
          foto: p.foto,
        },
      ]);
    }
  };

  // Balcão: código de barras / código do produto (ex.: ASS-001) + Enter
  const handlePdvBarcode = () => {
    const code = pdvBarcode.trim();
    if (!code) return;
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const found =
      products.find((p) => p.ativo && norm(p.codigo) === norm(code)) ||
      products.find((p) => p.ativo && norm(p.nome) === norm(code)) ||
      products.find((p) => p.ativo && norm(p.nome).includes(norm(code)));
    if (!found) {
      setPdvBarcodeMsg(`Código "${code}" não encontrado.`);
      setPdvBarcode('');
      return;
    }
    addPdvProduct(found);
    setPdvBarcodeMsg(`${found.nome} adicionado!`);
    setPdvBarcode('');
  };

  const saleId = useRef(newId('ord'));
  const finishPdvSale = async () => {
    if (!cashRegister || pdvCart.length === 0) return;
    const total = pdvCart.reduce((s, i) => s + i.precoUnitario * i.quantidade, 0);
    let num = '';
    const ok = await run(async () => {
      num = (await rpc('create_counter_sale', {
        p_id: saleId.current,
        p_itens: pdvCart.map((c) => ({ productId: c.productId, quantidade: c.quantidade })),
        p_pagamento: pdvPayment,
      })) as string;
    });
    if (!ok) return;
    saleId.current = newId('ord');
    setPdvCart([]);
    showToast(`Venda Balcão ${num} finalizada (${formatBRL(total)})!`);
  };

  const cashTotals = useMemo(() => {
    let pix = 0,
      dinheiro = 0,
      cartao = 0,
      sangrias = 0,
      suprimentos = 0;
    for (const m of cashRegister?.movimentacoes ?? []) {
      if (m.tipo === 'VENDA') {
        if (m.formaPagamento === 'PIX') pix += m.valor;
        else if (m.formaPagamento === 'DINHEIRO') dinheiro += m.valor;
        else if (m.formaPagamento === 'CARTAO_CREDITO') cartao += m.valor;
      } else if (m.tipo === 'SANGRIA') sangrias += m.valor;
      else if (m.tipo === 'SUPRIMENTO') suprimentos += m.valor;
    }
    const saldoGaveta = (cashRegister?.valorInicial ?? 0) + dinheiro + suprimentos - sangrias;
    return { pix, dinheiro, cartao, sangrias, suprimentos, saldoGaveta };
  }, [cashRegister]);

  const closeCashRegister = async () => {
    if (!cashRegister) return;
    if (!window.confirm('Deseja realmente fechar o caixa atual?')) return;
    if (await run(() => rpc('close_cash'))) showToast('Caixa fechado e salvo no histórico!');
  };

  // ==================== LOGIN / REGISTER VIEW ====================
  if (!isCloudConfigured || !sessionChecked || (sessionId && !currentUser)) {
    return (
      <div className="min-h-screen bg-[#0A0A0A] text-white flex flex-col items-center justify-center gap-4 p-6 text-center">
        <p>
          {!isCloudConfigured
            ? 'Supabase não configurado: defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.'
            : !sessionChecked
              ? 'Carregando...'
              : !online
                ? 'Sem conexão com o servidor. Tentando novamente...'
                : loaded
                  ? 'Cadastro não encontrado. Saia e fale com o Administrador.'
                  : 'Carregando...'}
        </p>
        {sessionId && (
          <button onClick={handleLogout} className="text-[#FF8C1A] underline text-sm">
            Sair
          </button>
        )}
      </div>
    );
  }

  if (!currentUser) {
    const roleLabel =
      regForm.role === 'ADMIN'
        ? 'Administrador'
        : regForm.role === 'USER'
          ? 'Usuário'
          : 'Cliente';

    return (
      <div className="min-h-screen bg-[#0A0A0A] flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md">
          {/* Logo da marca */}
          <div className="text-center mb-6">
            <img
              src="/logo-mercadim-header.jpg"
              alt="Mercadim Assados"
              className="w-full max-w-[420px] mx-auto rounded-2xl object-contain shadow-[0_0_40px_rgba(255,106,0,0.25)]"
            />
            <p className="text-[#FF8C1A] text-xs font-bold mt-3 tracking-[0.2em] uppercase">
              Assados, Acompanhamentos &amp; Sobremesas
            </p>
          </div>

          {/* ===== ABERTURA: Cadastre / Entre ===== */}
          {authScreen === 'WELCOME' && (
            <div className="space-y-3">
              <button
                onClick={() => setAuthScreen('REGISTER_FORM')}
                className="w-full bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] hover:from-[#E85D00] hover:to-[#E63500] text-white font-extrabold py-4 rounded-2xl text-lg shadow-lg shadow-orange-900/40 transition flex items-center justify-center gap-2"
              >
                <Users className="w-5 h-5" /> Cadastre
              </button>
              <button
                onClick={() => setAuthScreen('LOGIN')}
                className="w-full bg-[#171717] border-2 border-[#FF6A00]/60 hover:border-[#FF6A00] text-white font-extrabold py-4 rounded-2xl text-lg transition flex items-center justify-center gap-2"
              >
                <Store className="w-5 h-5 text-[#FF8C1A]" /> Entre
              </button>
              <p className="text-center text-xs text-[#8A8A8A] pt-2">
                {config.horarioFuncionamento} • Retirada no local
              </p>
            </div>
          )}

          {/* ===== ENTRAR ===== */}
          {authScreen === 'LOGIN' && (
            <div className="bg-[#171717] rounded-2xl shadow-xl overflow-hidden border border-[#2A2A2A]">
              <div className="flex items-center gap-2 px-4 pt-4">
                <button
                  onClick={() => setAuthScreen('WELCOME')}
                  className="p-2 rounded-xl bg-[#1F1F1F] hover:bg-[#262626] text-[#FF8C1A] transition"
                  title="Voltar"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <h2 className="text-lg font-extrabold text-white">Entre</h2>
              </div>
              <form onSubmit={handleLogin} className="p-5 space-y-4">
                <div>
                  <label className="text-xs font-semibold text-[#A3A3A3] uppercase">
                    E-mail
                  </label>
                  <input
                    className="w-full mt-1 border border-[#333333] rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
                    type="email"
                    placeholder="Seu e-mail"
                    value={loginInput}
                    onChange={(e) => setLoginInput(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#A3A3A3] uppercase">Senha</label>
                  <input
                    type="password"
                    className="w-full mt-1 border border-[#333333] rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
                    placeholder="••••••"
                    value={loginPass}
                    onChange={(e) => setLoginPass(e.target.value)}
                  />
                </div>
                <button
                  type="submit"
                  className="w-full bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] hover:from-[#E85D00] hover:to-[#E63500] text-white font-extrabold py-3 rounded-xl transition"
                >
                  Entrar
                </button>

              </form>
            </div>
          )}

          {/* ===== CADASTRE: formulário do perfil escolhido ===== */}
          {authScreen === 'REGISTER_FORM' && (
            <div className="bg-[#171717] rounded-2xl shadow-xl overflow-hidden border border-[#2A2A2A]">
              <div className="flex items-center gap-2 px-4 pt-4">
                <button
                  onClick={() => setAuthScreen('WELCOME')}
                  className="p-2 rounded-xl bg-[#1F1F1F] hover:bg-[#262626] text-[#FF8C1A] transition"
                  title="Voltar"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <h2 className="text-lg font-extrabold text-white">
                  Cadastro —{' '}
                  <span className="text-[#FF8C1A]">{roleLabel}</span>
                </h2>
              </div>
              <form onSubmit={handleRegister} className="p-5 space-y-3">
                <div className="grid grid-cols-3 gap-2">
                    {(['CLIENT', 'ADMIN', 'USER'] as UserRole[]).map((role) => (
                      <button
                        key={role}
                        type="button"
                        onClick={() => setRegForm((f) => ({ ...f, role }))}
                        className={`py-2.5 rounded-xl text-sm font-bold border-2 ${
                          regForm.role === role
                            ? 'border-[#FF6A00] bg-[#241A12] text-[#FF8C1A]'
                            : 'border-[#2A2A2A] text-[#A3A3A3]'
                        }`}
                      >
                        {role === 'ADMIN' ? 'Administrador' : role === 'USER' ? 'Usuário' : 'Cliente'}
                      </button>
                    ))}
                  </div>
                {regForm.role !== 'ADMIN' && (
                  <input
                    className="w-full border-2 border-[#FF6A00]/60 rounded-xl px-3 py-2 text-sm uppercase"
                    placeholder="Código do Administrador"
                    value={codigoConvite}
                    onChange={(e) => setCodigoConvite(e.target.value)}
                  />
                )}
                <div>
                  <label className="text-xs font-semibold text-[#A3A3A3]">Documento</label>
                  <div className="flex gap-2 mt-1">
                    {(['CPF', 'CNPJ'] as DocType[]).map((dt) => (
                      <button
                        key={dt}
                        type="button"
                        onClick={() => setRegForm({ ...regForm, docType: dt, documento: '' })}
                        className={`flex-1 py-2 rounded-lg text-xs font-bold border ${
                          regForm.docType === dt
                            ? 'bg-[#FF6A00] text-white border-[#FF6A00]'
                            : 'bg-[#1F1F1F] text-[#D4D4D4] border-[#333333]'
                        }`}
                      >
                        {dt}
                      </button>
                    ))}
                  </div>
                  <input
                    className="w-full mt-2 border border-[#333333] rounded-xl px-3 py-2 text-sm"
                    placeholder={regForm.docType === 'CPF' ? '000.000.000-00' : '00.000.000/0000-00'}
                    value={regForm.documento}
                    onChange={(e) =>
                      setRegForm({
                        ...regForm,
                        documento: formatDoc(e.target.value, regForm.docType),
                      })
                    }
                  />
                </div>

                {regForm.docType === 'CNPJ' && (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      className="w-full border border-[#333333] rounded-xl px-3 py-2 text-sm"
                      placeholder="Razão Social"
                      value={regForm.razaoSocial}
                      onChange={(e) => setRegForm({ ...regForm, razaoSocial: e.target.value })}
                    />
                    <input
                      className="w-full border border-[#333333] rounded-xl px-3 py-2 text-sm"
                      placeholder="Nome Fantasia"
                      value={regForm.nomeFantasia}
                      onChange={(e) => setRegForm({ ...regForm, nomeFantasia: e.target.value })}
                    />
                  </div>
                )}

                <input
                  className="w-full border border-[#333333] rounded-xl px-3 py-2 text-sm"
                  placeholder="Nome Completo / Responsável"
                  value={regForm.nome}
                  onChange={(e) => setRegForm({ ...regForm, nome: e.target.value })}
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    className="w-full border border-[#333333] rounded-xl px-3 py-2 text-sm"
                    placeholder="Telefone / WhatsApp"
                    value={regForm.telefone}
                    onChange={(e) => setRegForm({ ...regForm, telefone: formatPhone(e.target.value) })}
                  />
                  <input
                    type="email"
                    className="w-full border border-[#333333] rounded-xl px-3 py-2 text-sm"
                    placeholder="E-mail"
                    value={regForm.email}
                    onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                  />
                </div>
                <input
                  type="password"
                  className="w-full border border-[#333333] rounded-xl px-3 py-2 text-sm"
                  placeholder="Senha"
                  value={regForm.senha}
                  onChange={(e) => setRegForm({ ...regForm, senha: e.target.value })}
                />

                <div>
                  <label className="text-xs font-semibold text-[#A3A3A3]">Foto (Opcional)</label>
                  <input
                    type="file"
                    accept="image/*"
                    className="w-full mt-1 text-xs"
                    onChange={(e) =>
                      handleImageUpload(e.target.files?.[0], (b64) =>
                        setRegForm({ ...regForm, foto: b64 })
                      )
                    }
                  />
                </div>

                <button
                  type="submit"
                  className="w-full bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] hover:from-[#E85D00] hover:to-[#E63500] text-white font-extrabold py-3 rounded-xl"
                >
                  Criar Cadastro
                </button>
              </form>
            </div>
          )}
        </div>
        <p className="text-xs text-[#FFC46B]/70 mt-4">By Fabiano Aquino</p>
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg text-sm font-medium">
            {toast}
          </div>
        )}
      </div>
    );
  }

  const isAdmin = currentUser.role === 'ADMIN';
  const isStaff = currentUser.role === 'ADMIN' || currentUser.role === 'USER';
  const visibleCatalog = products.filter(
    (p) => p.ativo && (categoryFilter === 'TODOS' || p.categoria === categoryFilter)
  );
  const myOrders = orders.filter((o) => o.clienteId === currentUser.id);
  const unreadTotal = isStaff ? staffUnreadCount : clientUnreadCount;

  // ==================== MAIN APP ====================
  return (
    <div className="min-h-screen bg-[#0A0A0A] flex flex-col">
      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg text-sm font-medium">
          {toast}
        </div>
      )}

      {/* Header — escondido na Venda no Balcão */}
      {activeTab !== 'BALCAO' && (
      <header className="text-white sticky top-0 z-30 shadow-lg shadow-black/50 border-b-2 border-[#FF6A00]/60 bg-gradient-to-r from-[#0A0A0A] via-[#1A0E05] to-[#0A0A0A]">
        <div className="max-w-7xl mx-auto px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-[72px] h-[72px] sm:w-24 sm:h-24 rounded-md bg-black flex items-center shrink-0">
              <img
                src="/logo-mercadim-header.jpg"
                alt={config.nomeLoja}
                className="w-full h-9 sm:h-12 object-fill"
              />
            </div>
            <div className="hidden sm:block truncate">
              <p className="text-[11px] text-[#FFC46B] font-medium truncate">
                {currentUser.nome} ({currentUser.codigo}) •{' '}
                {currentUser.role === 'ADMIN'
                  ? 'Administrador'
                  : currentUser.role === 'USER'
                  ? 'Usuário'
                  : 'Cliente'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Selo Online / Modo local */}
            <span
              className={`text-[11px] font-bold rounded-full px-2.5 py-1.5 border whitespace-nowrap ${
                online
                  ? 'bg-green-500/20 text-green-300 border-green-500/40'
                  : 'bg-[#241A12] text-[#FFC46B] border-[#FF6A00]/40'
              }`}
            >
              {online ? '● Online' : '● Sem conexão'}
            </span>

            {/* Bell Notifications */}
            <button
              onClick={() => {
                setBellOpen(true);
                run(() => rpc('mark_read'));
              }}
              className="relative p-2 rounded-xl bg-[#171717]/15 hover:bg-[#171717]/25 transition"
              title="Notificações"
            >
              <Bell className="w-5 h-5" />
              {unreadTotal > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center animate-pulse">
                  {unreadTotal}
                </span>
              )}
            </button>

            {/* Cart button for Client */}
            {currentUser.role === 'CLIENT' && (
              <button
                onClick={() => setCartOpen(true)}
                className="relative flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FF6A00] text-black font-bold text-sm hover:bg-[#E85D00]"
              >
                <ShoppingCart className="w-4 h-4" />
                <span>{cart.length}</span>
              </button>
            )}

            <button
              onClick={handleLogout}
              className="p-2 rounded-xl bg-[#171717]/15 hover:bg-[#171717]/25 transition"
              title="Sair"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Nome de quem está usando, no celular */}
        <p className="sm:hidden px-4 pb-1.5 text-xs text-[#FFC46B] font-semibold truncate">
          Olá, {currentUser.nome}
        </p>

        {/* Navigation Bar */}
        <div className="overflow-x-auto no-scrollbar bg-[#111111] border-t border-[#FF6A00]/20">
          <div className="max-w-7xl mx-auto px-4 flex gap-1 py-1.5 text-xs font-semibold whitespace-nowrap">
            {currentUser.role === 'CLIENT' && (
              <>
                <button
                  onClick={() => setActiveTab('LOJA')}
                  className={`px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 text-sm font-extrabold whitespace-nowrap shadow-md transition ${
                    activeTab === 'LOJA' ? 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white ring-2 ring-white/90 shadow-orange-500/50' : 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white opacity-85 hover:opacity-100'
                  }`}
                >
                  <Store className="w-3.5 h-3.5" /> Comprar
                </button>
                {config.visibility.mostrarMeusPedidosCliente && (
                  <button
                    onClick={() => setActiveTab('MEUS_PEDIDOS')}
                    className={`px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 text-sm font-extrabold whitespace-nowrap shadow-md transition ${
                      activeTab === 'MEUS_PEDIDOS'
                        ? 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white ring-2 ring-white/90 shadow-orange-500/50'
                        : 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white opacity-85 hover:opacity-100'
                    }`}
                  >
                    <ClipboardList className="w-3.5 h-3.5" /> Meus Pedidos ({myOrders.length})
                  </button>
                )}
              </>
            )}

            {isStaff && (
              <>
                <button
                  onClick={() => setActiveTab('PEDIDOS')}
                  className={`px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 text-sm font-extrabold whitespace-nowrap shadow-md transition ${
                    activeTab === 'PEDIDOS' ? 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white ring-2 ring-white/90 shadow-orange-500/50' : 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white opacity-85 hover:opacity-100'
                  }`}
                >
                  <ClipboardList className="w-3.5 h-3.5" /> Pedidos App
                </button>
                {(isAdmin || config.visibility.mostrarVendaBalcaoParaUser) && (
                  <button
                    onClick={() => setActiveTab('BALCAO')}
                    className={`px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 text-sm font-extrabold whitespace-nowrap shadow-md transition ${
                      activeTab === 'BALCAO' ? 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white ring-2 ring-white/90 shadow-orange-500/50' : 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white opacity-85 hover:opacity-100'
                    }`}
                  >
                    <DollarSign className="w-3.5 h-3.5" /> Venda no Balcão
                  </button>
                )}
                {(isAdmin || config.visibility.mostrarCaixaParaUser) && (
                  <button
                    onClick={() => setActiveTab('CAIXA')}
                    className={`px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 text-sm font-extrabold whitespace-nowrap shadow-md transition ${
                      activeTab === 'CAIXA' ? 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white ring-2 ring-white/90 shadow-orange-500/50' : 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white opacity-85 hover:opacity-100'
                    }`}
                  >
                    <Wallet className="w-3.5 h-3.5" /> Fluxo de Caixa
                  </button>
                )}
                {isAdmin && (
                  <>
                    <button
                      onClick={() => setActiveTab('PRODUTOS')}
                      className={`px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 text-sm font-extrabold whitespace-nowrap shadow-md transition ${
                        activeTab === 'PRODUTOS' ? 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white ring-2 ring-white/90 shadow-orange-500/50' : 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white opacity-85 hover:opacity-100'
                      }`}
                    >
                      <Package className="w-3.5 h-3.5" /> Produtos
                    </button>
                    <button
                      onClick={() => setActiveTab('USUARIOS')}
                      className={`px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 text-sm font-extrabold whitespace-nowrap shadow-md transition ${
                        activeTab === 'USUARIOS' ? 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white ring-2 ring-white/90 shadow-orange-500/50' : 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white opacity-85 hover:opacity-100'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" /> Cadastros
                    </button>
                    <button
                      onClick={() => setActiveTab('CONFIG')}
                      className={`px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 text-sm font-extrabold whitespace-nowrap shadow-md transition ${
                        activeTab === 'CONFIG' ? 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white ring-2 ring-white/90 shadow-orange-500/50' : 'bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] text-white opacity-85 hover:opacity-100'
                      }`}
                    >
                      <Settings className="w-3.5 h-3.5" /> Configurações & PIX
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </header>
      )}

      {/* Main Content — Balcão usa o monitor inteiro */}
      <main
        className={`mx-auto w-full p-4 flex-1 ${
          activeTab === 'BALCAO' ? 'max-w-none px-3 sm:px-6' : 'max-w-7xl'
        }`}
      >
        {!online && (
          <div className="mb-4 bg-red-950 border border-red-500/40 rounded-xl p-3 text-red-200 text-sm">
            Sem conexão. Pedidos e vendas precisam de internet.
          </div>
        )}

        {/* Low stock alert for staff */}
        {isStaff && lowStockProducts.length > 0 && activeTab !== 'LOJA' && (
          <div className="mb-4 bg-[#241A12] border border-[#FF6A00]/30 rounded-xl p-3 flex items-center gap-2 text-[#FFB347] text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>Estoque baixo:</strong>{' '}
              {lowStockProducts.map((p) => `${p.nome} (${p.estoque} ${p.unidade === 'KG' ? 'kg' : 'un'})`).join(', ')}
            </span>
          </div>
        )}

        {/* ========== CLIENTE: LOJA / CATÁLOGO ========== */}
        {activeTab === 'LOJA' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {(['TODOS', 'Assados e Carnes', 'Acompanhamentos', 'Sobremesas'] as const).map(
                  (cat) => (
                    <button
                      key={cat}
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
                        categoryFilter === cat
                          ? 'bg-[#FF6A00] text-white border-orange-600'
                          : 'bg-[#171717] text-[#A3A3A3] hover:bg-[#241A12]'
                      }`}
                    >
                      {cat === 'TODOS' ? 'Todos' : cat}
                    </button>
                  )
                )}
              </div>

              {config.visibility.mostrarWhatsAppCliente && (
                <a
                  href={`https://wa.me/${config.whatsappLoja.replace(/\D/g, '')}?text=${encodeURIComponent(
                    'Olá! Gostaria de tirar uma dúvida sobre os produtos.'
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 bg-[#FF6A00] hover:bg-[#E85D00] text-white px-3.5 py-1.5 rounded-full text-xs font-semibold"
                >
                  <MessageCircle className="w-4 h-4" /> Falar no WhatsApp
                </a>
              )}
            </div>

            {(categoryFilter === 'TODOS' || categoryFilter === 'Acompanhamentos') && (
              <div className="bg-[#241A12] border border-[#FF6A00]/30 text-amber-900 rounded-xl px-4 py-2 text-xs font-medium">
                {config.avisoAcompanhamentos}
              </div>
            )}

            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-1.5">
              {visibleCatalog.map((prod) => (
                <div
                  key={prod.id}
                  className="bg-[#171717] rounded-lg border border-slate-100 overflow-hidden flex flex-col min-w-0"
                >
                  {prod.foto && (
                    <img src={prod.foto} alt={prod.nome} className="w-full h-20 object-cover" />
                  )}
                  <div className="p-1.5 flex-1 flex flex-col justify-between gap-1">
                    <div>
                      <h3 className="font-bold text-white text-[11px] leading-tight break-words">
                        {prod.nome}
                      </h3>
                      <span className="text-[#FF8C1A] font-extrabold text-[11px] whitespace-nowrap">
                        {formatBRL(prod.preco)}
                        {prod.unidade === 'KG' ? '/kg' : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        aria-label={prod.unidade === 'KG' ? 'Quantidade em kg' : 'Quantidade'}
                        step={prod.unidade === 'KG' ? '0.1' : '1'}
                        min={prod.unidade === 'KG' ? '0.1' : '1'}
                        max={prod.estoque}
                        value={qtyInputs[prod.id] ?? (prod.unidade === 'KG' ? '0.5' : '1')}
                        onChange={(e) =>
                          setQtyInputs((prev) => ({ ...prev, [prod.id]: e.target.value }))
                        }
                        className="w-1/2 min-w-0 border rounded-md px-1 py-1 text-xs"
                      />
                      <button
                        disabled={prod.estoque <= 0}
                        onClick={() => addToCart(prod)}
                        aria-label={`Adicionar ${prod.nome}`}
                        className="flex-1 bg-[#FF6A00] hover:bg-[#E85D00] disabled:bg-slate-300 text-white py-1.5 rounded-md flex justify-center"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                    {prod.estoque <= 0 && <p className="text-[10px] text-red-400">Esgotado</p>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ========== CLIENTE: MEUS PEDIDOS ========== */}
        {activeTab === 'MEUS_PEDIDOS' && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold">Meus Pedidos</h2>
            {myOrders.length === 0 ? (
              <div className="bg-[#171717] rounded-xl p-8 text-center text-[#8A8A8A] border">
                Você ainda não fez nenhum pedido.
              </div>
            ) : (
              myOrders.map((order) => (
                <div key={order.id} className="bg-[#171717] rounded-2xl p-4 border shadow-sm space-y-3">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <div>
                      <span className="font-bold text-white mr-2">Pedido {order.numero}</span>
                      <span
                        className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${STATUS_BADGE[order.status]}`}
                      >
                        {STATUS_LABEL[order.status]}
                      </span>
                    </div>
                    <span className="font-extrabold text-[#FF8C1A]">{formatBRL(order.total)}</span>
                  </div>

                  <div className="text-xs text-[#A3A3A3] space-y-1">
                    {order.itens.map((it) => (
                      <div key={it.productId} className="flex justify-between">
                        <span>
                          {it.quantidade} {it.unidade === 'KG' ? 'kg' : 'un'} x {it.nome}
                        </span>
                        <span>{formatBRL(it.precoUnitario * it.quantidade)}</span>
                      </div>
                    ))}
                  </div>

                  <div className="text-xs text-[#8A8A8A] flex flex-wrap gap-4 border-t pt-2">
                    <span>Pagamento: <strong>{order.formaPagamento.replace('_', ' ')}</strong></span>
                    <span>Retirada: <strong>{order.horarioRetirada}</strong></span>
                    {order.observacoes && <span>Obs: <strong>{order.observacoes}</strong></span>}
                  </div>

                  {/* PIX Payment & Receipt Upload */}
                  {order.formaPagamento === 'PIX' && order.status === 'AGUARDANDO_COMPROVANTE_PIX' && (
                    <div className="bg-[#241A12] border border-[#FF6A00]/30 rounded-xl p-3 space-y-2">
                      <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
                        <QrCode className="w-4 h-4" /> Pagamento via PIX
                      </div>
                      <p className="text-xs text-[#FFB347]">
                        Chave ({config.tipoChavePix}): <strong>{config.chavePix}</strong> • Recebedor:{' '}
                        <strong>{config.nomeRecebedorPix}</strong>
                      </p>
                      <label className="inline-flex items-center gap-2 bg-[#FF6A00] text-white px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer hover:bg-[#E85D00]">
                        <Upload className="w-4 h-4" /> Enviar Comprovante PIX
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          onChange={(e) =>
                            handleImageUpload(e.target.files?.[0], (b64) =>
                              attachPixReceipt(order.id, b64)
                            )
                          }
                        />
                      </label>
                    </div>
                  )}

                  {/* Change Info for Dinheiro */}
                  {order.formaPagamento === 'DINHEIRO' && order.precisaTroco && (
                    <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-900">
                      Troco solicitado para: <strong>{formatBRL(order.trocoPara || 0)}</strong>
                      {order.valorTrocoCalculado !== undefined && (
                        <div className="mt-1 font-bold text-sm">
                          Seu troco confirmado: {formatBRL(order.valorTrocoCalculado)}
                        </div>
                      )}
                    </div>
                  )}

                  {order.formaPagamento === 'CARTAO_CREDITO' && (
                    <div className="bg-[#0A0A0A] border rounded-xl p-2.5 text-xs text-[#A3A3A3] flex items-center gap-2">
                      <CreditCard className="w-4 h-4" /> Pagamento no cartão realizado na hora da retirada.
                    </div>
                  )}

                  {order.status === 'PRONTO_RETIRADA' && (
                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-emerald-800 font-bold text-sm flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5" /> Seu pedido está pronto para retirada! ({config.enderecoRetirada})
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* ========== STAFF: PEDIDOS APP ========== */}
        {activeTab === 'PEDIDOS' && isStaff && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold">Pedidos do Aplicativo</h2>
            {orders.filter((o) => o.origem === 'APP').length === 0 ? (
              <div className="bg-[#171717] rounded-xl p-8 text-center text-[#8A8A8A] border">
                Nenhum pedido recebido ainda.
              </div>
            ) : (
              orders
                .filter((o) => o.origem === 'APP')
                .map((order) => (
                  <div key={order.id} className="bg-[#171717] rounded-2xl p-4 border shadow-sm space-y-3">
                    <div className="flex flex-wrap justify-between items-center gap-2">
                      <div>
                        <span className="font-bold text-lg mr-2">{order.numero}</span>
                        <span className="text-sm text-[#A3A3A3] mr-2">{order.clienteNome}</span>
                        <span
                          className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${STATUS_BADGE[order.status]}`}
                        >
                          {STATUS_LABEL[order.status]}
                        </span>
                      </div>
                      <span className="font-extrabold text-[#FF8C1A] text-lg">
                        {formatBRL(order.total)}
                      </span>
                    </div>

                    <div className="text-sm text-[#D4D4D4] space-y-1 bg-[#0A0A0A] p-3 rounded-xl">
                      {order.itens.map((it) => (
                        <div key={it.productId} className="flex justify-between">
                          <span>
                            <strong>
                              {it.quantidade} {it.unidade === 'KG' ? 'kg' : 'un'}
                            </strong>{' '}
                            x {it.nome}
                          </span>
                          <span>{formatBRL(it.precoUnitario * it.quantidade)}</span>
                        </div>
                      ))}
                    </div>

                    <div className="text-xs text-[#A3A3A3] flex flex-wrap gap-4">
                      <span>Pagamento: <strong>{order.formaPagamento.replace('_', ' ')}</strong></span>
                      <span>Retirada: <strong>{order.horarioRetirada}</strong></span>
                      {order.observacoes && <span>Obs: <strong>{order.observacoes}</strong></span>}
                    </div>

                    {order.comprovantePix && (
                      <div className="border rounded-xl p-2 bg-[#0A0A0A] inline-block">
                        <p className="text-[11px] font-semibold text-[#8A8A8A] mb-1">
                          Comprovante PIX anexado:
                        </p>
                        <img
                          src={order.comprovantePix}
                          alt="Comprovante PIX"
                          className="h-28 rounded-lg object-contain"
                        />
                      </div>
                    )}

                    {order.formaPagamento === 'DINHEIRO' && order.precisaTroco && (
                      <div className="flex flex-wrap items-center gap-2 bg-blue-50 border border-blue-200 p-3 rounded-xl">
                        <span className="text-xs text-blue-900">
                          Cliente pediu troco para <strong>{formatBRL(order.trocoPara || 0)}</strong>.
                          Confirmar valor do troco:
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          placeholder={String(order.valorTrocoCalculado ?? 0)}
                          value={trocoInputs[order.id] ?? ''}
                          onChange={(e) =>
                            setTrocoInputs((prev) => ({ ...prev, [order.id]: e.target.value }))
                          }
                          className="border rounded-lg px-2 py-1 text-xs w-24 bg-[#171717]"
                        />
                        <button
                          onClick={() => setOrderChangeValue(order.id)}
                          className="bg-blue-600 text-white px-3 py-1 rounded-lg text-xs font-semibold"
                        >
                          Enviar Troco
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-2 border-t">
                      {order.status === 'AGUARDANDO_COMPROVANTE_PIX' && (
                        <button
                          onClick={() => {
                            if (window.confirm(`Conferiu o PIX de ${formatBRL(order.total)} no banco?`))
                              updateOrderStatus(order.id, 'EM_SEPARACAO');
                          }}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-1.5 rounded-lg text-xs font-bold"
                        >
                          Confirmar pagamento PIX
                        </button>
                      )}
                      {order.status === 'EM_SEPARACAO' && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'PRONTO_RETIRADA')}
                          className="bg-[#FF6A00] hover:bg-[#E85D00] text-white px-4 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-4 h-4" /> OK / Pronto para Retirada
                        </button>
                      )}
                      {order.status === 'PRONTO_RETIRADA' && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'FINALIZADO')}
                          className="bg-slate-800 hover:bg-slate-900 text-white px-4 py-1.5 rounded-lg text-xs font-bold"
                        >
                          Marcar como Retirado / Finalizado
                        </button>
                      )}
                      {order.status !== 'FINALIZADO' && order.status !== 'CANCELADO' && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'CANCELADO')}
                          className="border border-red-200 text-red-600 hover:bg-red-50 px-3 py-1.5 rounded-lg text-xs font-semibold"
                        >
                          Cancelar (Estornar Estoque)
                        </button>
                      )}
                    </div>
                  </div>
                ))
            )}
          </div>
        )}

        {/* ========== STAFF: VENDA NO BALCÃO (PDV) ========== */}
        {activeTab === 'BALCAO' && isStaff && (
          <div className="space-y-4">
            {!cashRegister ? (
              <div className="max-w-md mx-auto bg-[#171717] rounded-2xl p-6 border border-[#2A2A2A] shadow-lg text-center space-y-4">
                <span className="inline-flex w-16 h-16 rounded-2xl bg-gradient-to-br from-[#FF6A00] to-[#FF3D00] items-center justify-center shadow-lg shadow-orange-900/40">
                  <Wallet className="w-8 h-8 text-white" />
                </span>
                <button
                  onClick={() => setActiveTab('PEDIDOS')}
                  className="text-xs font-bold text-white bg-[#1F1F1F] border border-[#FF6A00]/60 rounded-full px-3 py-1.5"
                >
                  ← Voltar
                </button>
                <h2 className="text-xl font-extrabold text-white">Abrir Venda no Balcão</h2>
                <p className="text-xs text-[#A3A3A3]">
                  Informe o valor inicial em caixa (fundo de troco) para iniciar as vendas.
                </p>
                <input
                  type="number"
                  step="0.01"
                  placeholder="Ex: 100.00"
                  value={pdvOpenAmount}
                  onChange={(e) => setPdvOpenAmount(e.target.value)}
                  className="w-full border border-[#333333] rounded-xl px-3 py-2.5 text-center text-lg font-bold"
                />
                {cashHistory.length > 0 && (
                  <p className="text-[11px] font-semibold text-[#FFC46B]">
                    Valor já preenchido com o último fechamento do caixa (
                    {formatBRL(cashHistory[0].saldoFinalEsperado || 0)}) — pode mudar se quiser.
                  </p>
                )}
                <button
                  onClick={openCashRegister}
                  className="w-full bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] hover:from-[#E85D00] hover:to-[#E63500] text-white font-extrabold py-3 rounded-xl"
                >
                  Abrir Caixa e Iniciar Vendas
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Título + caixa aberto */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xl sm:text-2xl font-extrabold text-white flex items-center gap-2">
                    <Flame className="w-6 h-6 text-[#FF6A00]" /> Venda no Balcão
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                  onClick={() => setActiveTab('PEDIDOS')}
                  className="text-xs font-bold text-white bg-[#1F1F1F] border border-[#FF6A00]/60 rounded-full px-3 py-1.5"
                >
                  ← Voltar
                </button>
                    <span className="text-xs font-semibold text-[#FFC46B] bg-[#241A12] border border-[#FF6A00]/40 rounded-full px-3 py-1.5">
                      Caixa aberto • {cashRegister.operadorNome} • {formatBRL(cashTotals.saldoGaveta)}
                    </span>
                    <button
                      onClick={closeCashRegister}
                      className="text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-full px-3 py-1.5 shadow"
                    >
                      Fechar Caixa
                    </button>
                  </div>
                </div>

                {/* Código de barras + busca */}
                <div className="bg-[#171717] border border-[#2A2A2A] rounded-xl p-2 flex flex-col lg:flex-row gap-2">
                  <div className="flex-1">
                    <label className="text-xs font-bold text-[#FF8C1A] uppercase tracking-wide flex items-center gap-1.5">
                      <Barcode className="w-4 h-4" /> Código de barras / código do produto
                    </label>
                    <input
                      autoFocus
                      value={pdvBarcode}
                      onChange={(e) => {
                        setPdvBarcode(e.target.value);
                        setPdvBarcodeMsg(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handlePdvBarcode();
                      }}
                      placeholder="Bipe ou digite o código (ex.: ASS-001) e aperte Enter"
                      className="w-full mt-1 border-2 border-[#FF6A00]/60 rounded-lg px-3 py-1.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#FF6A00] focus:border-[#FF6A00]"
                    />
                    {pdvBarcodeMsg && (
                      <p className="text-xs font-semibold text-[#FFC46B] mt-1.5">{pdvBarcodeMsg}</p>
                    )}
                  </div>
                  <div className="lg:w-80">
                    <label className="text-xs font-bold text-[#A3A3A3] uppercase tracking-wide">
                      Buscar produto
                    </label>
                    <input
                      value={pdvSearch}
                      onChange={(e) => setPdvSearch(e.target.value)}
                      placeholder="Nome do produto..."
                      className="w-full mt-1 border border-[#333333] rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
                    />
                  </div>
                </div>

                {/* Produtos + comanda */}
                <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
                  {/* Grade de produtos */}
                  <div className="xl:col-span-2">
                    <div className="flex flex-wrap gap-2 mb-3">
                      {(['TODOS', 'Assados e Carnes', 'Acompanhamentos', 'Sobremesas'] as const).map(
                        (cat) => (
                          <button
                            key={cat}
                            onClick={() => setCategoryFilter(cat)}
                            className={`px-3 py-1.5 rounded-full text-xs font-bold transition ${
                              categoryFilter === cat
                                ? 'bg-[#FF6A00] text-black shadow-md shadow-orange-900/50'
                                : 'bg-[#1F1F1F] text-[#D4D4D4] border border-[#333333] hover:border-[#FF6A00]/60'
                            }`}
                          >
                            {cat === 'TODOS' ? 'Todos' : cat}
                          </button>
                        )
                      )}
                    </div>
                    <div className="grid grid-cols-4 sm:grid-cols-5 lg:grid-cols-6 2xl:grid-cols-8 gap-2">
                      {products
                        .filter(
                          (p) =>
                            p.ativo &&
                            (categoryFilter === 'TODOS' || p.categoria === categoryFilter) &&
                            (pdvSearch.trim() === '' ||
                              p.nome.toLowerCase().includes(pdvSearch.toLowerCase()) ||
                              p.codigo.toLowerCase().includes(pdvSearch.toLowerCase()))
                        )
                        .map((p) => (
                          <button
                            key={p.id}
                            onClick={() => addPdvProduct(p)}
                            className="bg-[#171717] border border-[#2A2A2A] rounded-2xl overflow-hidden text-left hover:border-[#FF6A00] hover:shadow-lg hover:shadow-orange-900/20 transition group"
                          >
                            {p.foto && (
                              <img
                                src={p.foto}
                                alt={p.nome}
                                className="w-full h-12 sm:h-14 object-cover group-hover:scale-[1.03] transition"
                              />
                            )}
                            <div className="p-2">
                              <div className="font-extrabold text-xs text-white leading-tight">
                                {p.nome}
                              </div>
                              <div className="text-[11px] font-bold text-[#FF8C1A] mt-0.5">
                                {p.codigo}
                              </div>
                              <div className="flex items-center justify-between mt-1.5">
                                <span className="font-extrabold text-[#FF8C1A] text-xs">
                                  {formatBRL(p.preco)}
                                  {p.unidade === 'KG' ? '/kg' : ''}
                                </span>
                                <span className="text-[11px] text-[#8A8A8A]">
                                  {p.estoque} {p.unidade === 'KG' ? 'kg' : 'un'}
                                </span>
                              </div>
                            </div>
                          </button>
                        ))}
                    </div>
                  </div>

                  {/* Comanda */}
                  <div className="bg-[#171717] rounded-2xl border border-[#2A2A2A] p-4 shadow-lg flex flex-col gap-4 xl:sticky xl:top-36">
                    <h3 className="font-extrabold text-white flex items-center gap-2 text-base">
                      <ShoppingCart className="w-5 h-5 text-[#FF6A00]" /> Comanda Balcão
                    </h3>
                    {pdvCart.length === 0 ? (
                      <p className="text-xs text-[#737373]">
                        Bipe o código de barras ou clique nos produtos para adicionar.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-[45vh] overflow-y-auto no-scrollbar pr-1">
                        {pdvCart.map((it) => (
                          <div
                            key={it.productId}
                            className="flex justify-between items-center gap-2 text-xs border-b border-[#2A2A2A] pb-2"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-white truncate">{it.nome}</div>
                              <div className="text-[#8A8A8A]">
                                {formatBRL(it.precoUnitario)}
                                {it.unidade === 'KG' ? '/kg' : ''} •{' '}
                                <span className="text-[#FFC46B] font-bold">
                                  {formatBRL(it.precoUnitario * it.quantidade)}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() =>
                                  setPdvCart((prev) =>
                                    prev
                                      .map((c) =>
                                        c.productId === it.productId
                                          ? {
                                              ...c,
                                              quantidade: Number(
                                                (c.quantidade - (c.unidade === 'KG' ? 0.5 : 1)).toFixed(3)
                                              ),
                                            }
                                          : c
                                      )
                                      .filter((c) => c.quantidade > 0)
                                  )
                                }
                                className="w-7 h-7 rounded-lg bg-[#1F1F1F] border border-[#333333] text-white flex items-center justify-center hover:border-[#FF6A00]"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="w-12 text-center font-extrabold text-white text-sm">
                                {it.quantidade} {it.unidade === 'KG' ? 'kg' : 'un'}
                              </span>
                              <button
                                onClick={() => {
                                  const p = products.find((x) => x.id === it.productId);
                                  if (p) addPdvProduct(p);
                                }}
                                className="w-7 h-7 rounded-lg bg-[#1F1F1F] border border-[#333333] text-white flex items-center justify-center hover:border-[#FF6A00]"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() =>
                                  setPdvCart((prev) => prev.filter((c) => c.productId !== it.productId))
                                }
                                className="text-red-400 hover:text-red-300 ml-1"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="space-y-3 border-t border-[#2A2A2A] pt-3">
                      <div className="flex justify-between font-extrabold text-xl text-white">
                        <span>Total</span>
                        <span className="text-[#FF8C1A]">
                          {formatBRL(
                            pdvCart.reduce((s, i) => s + i.precoUnitario * i.quantidade, 0)
                          )}
                        </span>
                      </div>
                      <select
                        className="w-full border border-[#333333] rounded-xl px-3 py-2.5 text-sm"
                        value={pdvPayment}
                        onChange={(e) => setPdvPayment(e.target.value as PaymentMethod)}
                      >
                        <option value="DINHEIRO">Dinheiro</option>
                        <option value="PIX">PIX</option>
                        <option value="CARTAO_CREDITO">Cartão de Crédito</option>
                      </select>
                      <button
                        disabled={pdvCart.length === 0}
                        onClick={finishPdvSale}
                        className="w-full bg-gradient-to-r from-[#FF6A00] to-[#FF3D00] hover:from-[#E85D00] hover:to-[#E63500] disabled:from-[#333333] disabled:to-[#333333] disabled:text-[#737373] text-white font-extrabold py-3 rounded-xl text-base"
                      >
                        Finalizar Venda no Balcão
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ========== STAFF: FLUXO DE CAIXA ========== */}
        {activeTab === 'CAIXA' && isStaff && (
          <div className="space-y-6">
            {!cashRegister ? (
              <div className="bg-[#171717] rounded-xl p-6 border text-center text-[#A3A3A3]">
                O caixa está fechado no momento. Abra na aba <strong>Venda no Balcão</strong>.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="bg-[#171717] p-4 rounded-xl border">
                    <div className="text-xs text-[#8A8A8A]">Valor Inicial</div>
                    <div className="text-lg font-extrabold">{formatBRL(cashRegister.valorInicial)}</div>
                  </div>
                  <div className="bg-[#171717] p-4 rounded-xl border">
                    <div className="text-xs text-[#8A8A8A]">Vendas Dinheiro</div>
                    <div className="text-lg font-extrabold text-emerald-700">
                      {formatBRL(cashTotals.dinheiro)}
                    </div>
                  </div>
                  <div className="bg-[#171717] p-4 rounded-xl border">
                    <div className="text-xs text-[#8A8A8A]">Vendas PIX / Cartão</div>
                    <div className="text-lg font-extrabold text-blue-700">
                      {formatBRL(cashTotals.pix + cashTotals.cartao)}
                    </div>
                  </div>
                  <div className="bg-[#241A12] p-4 rounded-xl border border-[#FF6A00]/40">
                    <div className="text-xs text-[#FF8C1A] font-semibold">Saldo Esperado em Gaveta</div>
                    <div className="text-xl font-extrabold text-orange-800">
                      {formatBRL(cashTotals.saldoGaveta)}
                    </div>
                  </div>
                </div>

                {/* Sangria / Suprimento */}
                <div className="bg-[#171717] rounded-2xl border p-4 flex flex-wrap items-end gap-3">
                  <div>
                    <label className="text-xs font-semibold text-[#A3A3A3]">Tipo</label>
                    <select
                      className="block border rounded-lg px-3 py-2 text-sm mt-1"
                      value={cashMoveType}
                      onChange={(e) => setCashMoveType(e.target.value as 'SANGRIA' | 'SUPRIMENTO')}
                    >
                      <option value="SANGRIA">Sangria (Saída)</option>
                      <option value="SUPRIMENTO">Suprimento (Reforço)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#A3A3A3]">Valor (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      className="block border rounded-lg px-3 py-2 text-sm mt-1 w-32"
                      value={cashMoveValue}
                      onChange={(e) => setCashMoveValue(e.target.value)}
                    />
                  </div>
                  <div className="flex-1 min-w-[180px]">
                    <label className="text-xs font-semibold text-[#A3A3A3]">Motivo / Descrição</label>
                    <input
                      className="block w-full border rounded-lg px-3 py-2 text-sm mt-1"
                      placeholder="Ex: Pagamento fornecedor"
                      value={cashMoveDesc}
                      onChange={(e) => setCashMoveDesc(e.target.value)}
                    />
                  </div>
                  <button
                    onClick={addCashMovement}
                    className="bg-slate-800 text-white px-4 py-2 rounded-lg text-sm font-semibold"
                  >
                    Registrar
                  </button>
                  <button
                    onClick={closeCashRegister}
                    className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
                  >
                    Fechar Caixa
                  </button>
                </div>

                {/* Movements list */}
                <div className="bg-[#171717] rounded-2xl border p-4">
                  <h3 className="font-bold mb-3">Movimentações do Caixa Atual</h3>
                  {cashRegister.movimentacoes.length === 0 ? (
                    <p className="text-xs text-[#737373]">Nenhuma movimentação ainda.</p>
                  ) : (
                    <div className="space-y-2">
                      {cashRegister.movimentacoes.map((m) => (
                        <div key={m.id} className="flex justify-between items-center text-sm border-b pb-2">
                          <div className="flex items-center gap-2">
                            {m.tipo === 'SANGRIA' ? (
                              <ArrowDownCircle className="w-4 h-4 text-red-500" />
                            ) : (
                              <ArrowUpCircle className="w-4 h-4 text-emerald-500" />
                            )}
                            <div>
                              <div className="font-medium">{m.descricao}</div>
                              <div className="text-[11px] text-[#737373]">
                                {m.tipo} {m.formaPagamento ? `• ${m.formaPagamento}` : ''}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`font-bold ${
                              m.tipo === 'SANGRIA' ? 'text-red-600' : 'text-emerald-700'
                            }`}
                          >
                            {m.tipo === 'SANGRIA' ? '-' : '+'} {formatBRL(m.valor)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Cash History */}
            <div className="bg-[#171717] rounded-2xl border p-4">
              <h3 className="font-bold flex items-center gap-2 mb-3">
                <History className="w-4 h-4" /> Histórico de Caixas Fechados
              </h3>
              {cashHistory.length === 0 ? (
                <p className="text-xs text-[#737373]">Nenhum caixa fechado anteriormente.</p>
              ) : (
                <div className="space-y-2">
                  {cashHistory.map((h) => (
                    <div key={h.id} className="border rounded-xl p-3 text-xs flex flex-wrap justify-between gap-2">
                      <div>
                        <strong>Operador:</strong> {h.operadorNome} • Fechado em{' '}
                        {h.fechadoEm ? new Date(h.fechadoEm).toLocaleString('pt-BR') : '-'}
                      </div>
                      <div className="flex gap-3 font-semibold">
                        <span>PIX: {formatBRL(h.totalPix || 0)}</span>
                        <span>Dinheiro: {formatBRL(h.totalDinheiro || 0)}</span>
                        <span>Cartão: {formatBRL(h.totalCartao || 0)}</span>
                        <span className="text-[#FF8C1A]">
                          Gaveta: {formatBRL(h.saldoFinalEsperado || 0)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ========== ADMIN: PRODUTOS ========== */}
        {activeTab === 'PRODUTOS' && isAdmin && (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold">Cadastro de Produtos ({products.length})</h2>
              <button
                onClick={openNewProduct}
                className="bg-[#FF6A00] hover:bg-[#E85D00] text-white px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Novo Produto
              </button>
            </div>

            <div className="bg-[#171717] rounded-2xl border overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#0A0A0A] border-b text-xs uppercase text-[#8A8A8A]">
                  <tr>
                    <th className="p-3">Produto</th>
                    <th className="p-3">Categoria</th>
                    <th className="p-3">Preço</th>
                    <th className="p-3">Estoque</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {products.map((p) => (
                    <tr key={p.id} className="hover:bg-[#1F1F1F]">
                      <td className="p-3 flex items-center gap-2.5">
                        {p.foto && (
                          <img src={p.foto} alt={p.nome} className="w-10 h-10 rounded-lg object-cover" />
                        )}
                        <div>
                          <div className="font-semibold">{p.nome}</div>
                          <div className="text-[11px] text-[#737373]">{p.codigo}</div>
                        </div>
                      </td>
                      <td className="p-3 text-xs">{p.categoria}</td>
                      <td className="p-3 font-bold">
                        {formatBRL(p.preco)}
                        {p.unidade === 'KG' ? '/kg' : ''}
                      </td>
                      <td className="p-3">
                        <span
                          className={`font-semibold ${
                            p.estoque <= p.estoqueMinimo ? 'text-red-600' : 'text-[#D4D4D4]'
                          }`}
                        >
                          {p.estoque} {p.unidade === 'KG' ? 'kg' : 'un'}
                        </span>
                      </td>
                      <td className="p-3">
                        <button
                          onClick={() => toggleProduct(p)}
                          className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            p.ativo ? 'bg-emerald-100 text-emerald-800' : 'bg-[#262626] text-[#A3A3A3]'
                          }`}
                        >
                          {p.ativo ? 'Ativo' : 'Pausado'}
                        </button>
                      </td>
                      <td className="p-3 text-right space-x-2">
                        <button
                          onClick={() => openEditProduct(p)}
                          className="text-blue-600 hover:underline"
                          title="Editar"
                        >
                          <Edit3 className="w-4 h-4 inline" />
                        </button>
                        <button
                          onClick={() => deleteProduct(p)}
                          className="text-red-600 hover:underline"
                          title="Excluir"
                        >
                          <Trash2 className="w-4 h-4 inline" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ========== ADMIN: USUÁRIOS / CADASTROS ========== */}
        {activeTab === 'USUARIOS' && isAdmin && (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold">Cadastros ({users.length})</h2>
              <p className="text-xs text-[#8A8A8A]">
                Cada código vale para um cadastro.
              </p>
            </div>

            <div className="bg-[#171717] rounded-2xl border p-4 space-y-3">
              <div className="flex flex-wrap gap-2">
                {(['CLIENT', 'USER'] as UserRole[]).map((role) => (
                  <button
                    key={role}
                    onClick={() => run(() => rpc('create_invite', { p_role: role })).then(loadInvites)}
                    className="bg-[#FF6A00] text-white font-bold text-sm px-4 py-2 rounded-xl"
                  >
                    Gerar código de {role === 'USER' ? 'Usuário' : 'Cliente'}
                  </button>
                ))}
              </div>
              {invites.map((c) => (
                <div key={c.code} className="flex items-center justify-between gap-2 text-sm">
                  <span>
                    <span className="font-mono font-bold text-[#FF8C1A] select-all">{c.code}</span>{' '}
                    • {c.role === 'USER' ? 'Usuário' : 'Cliente'}
                  </span>
                  <button
                    onClick={() => run(() => rpc('delete_invite', { p_code: c.code })).then(loadInvites)}
                    className="text-red-600"
                    title="Apagar código"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="bg-[#171717] rounded-2xl border overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#0A0A0A] border-b text-xs uppercase text-[#8A8A8A]">
                  <tr>
                    <th className="p-3">Código</th>
                    <th className="p-3">Nome</th>
                    <th className="p-3">Tipo</th>
                    <th className="p-3">Documento</th>
                    <th className="p-3">Telefone</th>
                    <th className="p-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="p-3 font-mono text-xs">{u.codigo}</td>
                      <td className="p-3 font-semibold">{u.nome}</td>
                      <td className="p-3 text-xs">{u.role}</td>
                      <td className="p-3 text-xs">
                        {u.docType}: {u.documento}
                      </td>
                      <td className="p-3 text-xs">{u.telefone}</td>
                      <td className="p-3 text-right space-x-2">
                        <button onClick={() => openEditUser(u)} className="text-blue-600">
                          <Edit3 className="w-4 h-4 inline" />
                        </button>
                        <button onClick={() => deleteUser(u)} className="text-red-600">
                          <Trash2 className="w-4 h-4 inline" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ========== ADMIN: CONFIGURAÇÕES & PIX ========== */}
        {activeTab === 'CONFIG' && isAdmin && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#171717] rounded-2xl border p-5 space-y-3">
              <h2 className="font-bold text-lg">Dados da Loja & PIX</h2>
              <div>
                <label className="text-xs font-semibold text-[#A3A3A3]">Nome do Mercadinho</label>
                <input
                  className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                  value={config.nomeLoja}
                  onChange={(e) => updateConfig({ ...config, nomeLoja: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-[#A3A3A3]">Tipo Chave PIX</label>
                  <select
                    className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                    value={config.tipoChavePix}
                    onChange={(e) => updateConfig({ ...config, tipoChavePix: e.target.value })}
                  >
                    <option value="CNPJ">CNPJ</option>
                    <option value="CPF">CPF</option>
                    <option value="E-mail">E-mail</option>
                    <option value="Telefone">Telefone</option>
                    <option value="Aleatória">Aleatória</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#A3A3A3]">Chave PIX</label>
                  <input
                    className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                    value={config.chavePix}
                    onChange={(e) => updateConfig({ ...config, chavePix: e.target.value })}
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-[#A3A3A3]">Nome do Recebedor PIX</label>
                <input
                  className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                  value={config.nomeRecebedorPix}
                  onChange={(e) => updateConfig({ ...config, nomeRecebedorPix: e.target.value })}
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[#A3A3A3]">WhatsApp da Loja (Dúvidas)</label>
                <input
                  className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                  value={config.whatsappLoja}
                  onChange={(e) => updateConfig({ ...config, whatsappLoja: e.target.value })}
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[#A3A3A3]">Endereço para Retirada</label>
                <input
                  className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                  value={config.enderecoRetirada}
                  onChange={(e) => updateConfig({ ...config, enderecoRetirada: e.target.value })}
                />
              </div>
              <button
                onClick={() => showToast('Configurações salvas!')}
                className="bg-[#FF6A00] text-white px-4 py-2 rounded-xl text-sm font-semibold"
              >
                Salvar Configurações
              </button>
            </div>

            <div className="bg-[#171717] rounded-2xl border p-5 space-y-3">
              <h2 className="font-bold text-lg">Controle de Visibilidade (Menus)</h2>
              <p className="text-xs text-[#8A8A8A]">
                Escolha o que fica visível ou oculto para Clientes e Usuários.
              </p>
              {[
                { key: 'mostrarVendaBalcaoParaUser', label: 'Mostrar Venda no Balcão para Usuários' },
                { key: 'mostrarCaixaParaUser', label: 'Mostrar Fluxo de Caixa para Usuários' },
                { key: 'mostrarWhatsAppCliente', label: 'Mostrar botão WhatsApp para Clientes' },
                { key: 'mostrarMeusPedidosCliente', label: 'Mostrar aba Meus Pedidos para Clientes' },
                { key: 'mostrarObservacoesPedido', label: 'Permitir observações no pedido' },
              ].map((item) => {
                const k = item.key as keyof typeof config.visibility;
                const enabled = config.visibility[k];
                return (
                  <button
                    key={k}
                    onClick={() =>
                      updateConfig({
                        ...config,
                        visibility: { ...config.visibility, [k]: !enabled },
                      })
                    }
                    className="w-full flex items-center justify-between border rounded-xl p-3 text-sm hover:bg-[#1F1F1F]"
                  >
                    <span>{item.label}</span>
                    {enabled ? (
                      <Eye className="w-5 h-5 text-emerald-600" />
                    ) : (
                      <EyeOff className="w-5 h-5 text-[#737373]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </main>

      <footer className="text-center text-xs text-[#737373] py-4 border-t bg-[#171717]">
        {config.nomeLoja} • Retirada no local • By Fabiano Aquino
      </footer>

      {/* ========== MODAL: CARRINHO & CHECKOUT ========== */}
      {cartOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex justify-end">
          <div className="bg-[#171717] w-full max-w-md h-full flex flex-col p-5 overflow-y-auto">
            <div className="flex justify-between items-center border-b pb-3">
              <h3 className="font-bold text-lg">Seu Carrinho</h3>
              <button onClick={() => setCartOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            {cart.length === 0 ? (
              <p className="text-sm text-[#8A8A8A] py-8 text-center">Seu carrinho está vazio.</p>
            ) : (
              <div className="space-y-4 py-4 flex-1">
                {cart.map((item) => (
                  <div key={item.productId} className="flex justify-between items-center border-b pb-2">
                    <div>
                      <div className="font-semibold text-sm">{item.nome}</div>
                      <div className="text-xs text-[#8A8A8A]">
                        {item.quantidade} {item.unidade === 'KG' ? 'kg' : 'un'} x{' '}
                        {formatBRL(item.precoUnitario)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm">
                        {formatBRL(item.precoUnitario * item.quantidade)}
                      </span>
                      <button
                        onClick={() =>
                          setCart((prev) => prev.filter((c) => c.productId !== item.productId))
                        }
                        className="text-red-500"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}

                <div className="space-y-3 pt-2">
                  <div>
                    <label className="text-xs font-semibold text-[#A3A3A3]">Horário de Retirada</label>
                    <input
                      className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                      placeholder="Ex: Imediato ou 12:30"
                      value={pickupTime}
                      onChange={(e) => setPickupTime(e.target.value)}
                    />
                  </div>

                  {config.visibility.mostrarObservacoesPedido && (
                    <div>
                      <label className="text-xs font-semibold text-[#A3A3A3]">Observações</label>
                      <textarea
                        className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                        rows={2}
                        placeholder="Ex: Cortar o frango em pedaços..."
                        value={orderObs}
                        onChange={(e) => setOrderObs(e.target.value)}
                      />
                    </div>
                  )}

                  <div>
                    <label className="text-xs font-semibold text-[#A3A3A3]">Forma de Pagamento</label>
                    <div className="grid grid-cols-3 gap-2 mt-1">
                      {(['PIX', 'DINHEIRO', 'CARTAO_CREDITO'] as PaymentMethod[]).map((pm) => (
                        <button
                          key={pm}
                          type="button"
                          onClick={() => setCheckoutPayment(pm)}
                          className={`py-2 px-1 rounded-lg text-[11px] font-bold border ${
                            checkoutPayment === pm
                              ? 'bg-[#FF6A00] text-white border-orange-600'
                              : 'bg-[#171717] text-[#A3A3A3]'
                          }`}
                        >
                          {pm === 'PIX' ? 'PIX' : pm === 'DINHEIRO' ? 'Dinheiro' : 'Cartão'}
                        </button>
                      ))}
                    </div>
                  </div>

                  {checkoutPayment === 'PIX' && (
                    <div className="bg-[#241A12] border border-[#FF6A00]/30 rounded-xl p-3 text-xs text-amber-900">
                      Chave PIX ({config.tipoChavePix}): <strong>{config.chavePix}</strong>. Após
                      finalizar, anexe o comprovante em <strong>Meus Pedidos</strong>.
                    </div>
                  )}

                  {checkoutPayment === 'DINHEIRO' && (
                    <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 space-y-2 text-xs">
                      <label className="flex items-center gap-2 font-semibold text-blue-900">
                        <input
                          type="checkbox"
                          checked={needChange}
                          onChange={(e) => setNeedChange(e.target.checked)}
                        />
                        Precisa de troco?
                      </label>
                      {needChange && (
                        <input
                          type="number"
                          step="0.01"
                          placeholder="Troco para quanto? (Ex: 100)"
                          value={changeFor}
                          onChange={(e) => setChangeFor(e.target.value)}
                          className="w-full border rounded-lg px-3 py-1.5 bg-[#171717]"
                        />
                      )}
                    </div>
                  )}

                  {checkoutPayment === 'CARTAO_CREDITO' && (
                    <div className="bg-[#0A0A0A] border rounded-xl p-3 text-xs text-[#A3A3A3]">
                      Pagamento no cartão de crédito feito na hora da retirada.
                    </div>
                  )}
                </div>
              </div>
            )}

            {cart.length > 0 && (
              <div className="border-t pt-3 space-y-3">
                <div className="flex justify-between font-extrabold text-lg">
                  <span>Total</span>
                  <span className="text-[#FF8C1A]">{formatBRL(cartTotal)}</span>
                </div>
                <button
                  onClick={finalizeOrder}
                  className="w-full bg-[#FF6A00] hover:bg-[#E85D00] text-white font-bold py-3 rounded-xl"
                >
                  Finalizar Pedido (Retirada)
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========== MODAL: NOTIFICAÇÕES (SININHO) ========== */}
      {bellOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-[#171717] rounded-2xl w-full max-w-md p-5 space-y-3 max-h-[80vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold">Notificações</h3>
              <button onClick={() => setBellOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            {(isStaff ? orders.filter((o) => o.origem === 'APP') : myOrders).slice(0, 10).map((o) => (
              <div key={o.id} className="border rounded-xl p-3 text-xs space-y-1">
                <div className="flex justify-between font-bold">
                  <span>Pedido {o.numero}</span>
                  <span>{STATUS_LABEL[o.status]}</span>
                </div>
                <div className="text-[#8A8A8A]">
                  {o.clienteNome} • {formatBRL(o.total)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========== MODAL: PRODUTO (ADMIN) ========== */}
      {productModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={saveProduct}
            className="bg-[#171717] rounded-2xl w-full max-w-md p-5 space-y-3 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold">{editingProductId ? 'Editar Produto' : 'Novo Produto'}</h3>
              <button type="button" onClick={() => setProductModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              required
              className="w-full border rounded-lg px-3 py-2 text-sm"
              placeholder="Nome do produto"
              value={prodForm.nome}
              onChange={(e) => setProdForm({ ...prodForm, nome: e.target.value })}
            />
            <textarea
              className="w-full border rounded-lg px-3 py-2 text-sm"
              placeholder="Descrição / recheio"
              value={prodForm.descricao}
              onChange={(e) => setProdForm({ ...prodForm, descricao: e.target.value })}
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                className="border rounded-lg px-3 py-2 text-sm"
                value={prodForm.categoria}
                onChange={(e) =>
                  setProdForm({ ...prodForm, categoria: e.target.value as ProductCategory })
                }
              >
                <option value="Assados e Carnes">Assados e Carnes</option>
                <option value="Acompanhamentos">Acompanhamentos</option>
                <option value="Sobremesas">Sobremesas</option>
              </select>
              <select
                className="border rounded-lg px-3 py-2 text-sm"
                value={prodForm.unidade}
                onChange={(e) => setProdForm({ ...prodForm, unidade: e.target.value as SaleUnit })}
              >
                <option value="UN">Por Unidade (un)</option>
                <option value="KG">Por Quilo (kg)</option>
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                required
                type="number"
                step="0.01"
                className="border rounded-lg px-3 py-2 text-sm"
                placeholder="Preço (R$)"
                value={prodForm.preco}
                onChange={(e) => setProdForm({ ...prodForm, preco: e.target.value })}
              />
              <input
                required
                type="number"
                step="0.1"
                className="border rounded-lg px-3 py-2 text-sm"
                placeholder="Estoque"
                value={prodForm.estoque}
                onChange={(e) => setProdForm({ ...prodForm, estoque: e.target.value })}
              />
              <input
                type="number"
                step="0.1"
                className="border rounded-lg px-3 py-2 text-sm"
                placeholder="Mínimo"
                value={prodForm.estoqueMinimo}
                onChange={(e) => setProdForm({ ...prodForm, estoqueMinimo: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#A3A3A3]">URL da Foto (Opcional)</label>
              <input
                className="w-full border rounded-lg px-3 py-2 text-sm mt-1"
                placeholder="https://..."
                value={prodForm.foto}
                onChange={(e) => setProdForm({ ...prodForm, foto: e.target.value })}
              />
              <input
                type="file"
                accept="image/*"
                className="w-full text-xs mt-1"
                onChange={(e) =>
                  handleImageUpload(e.target.files?.[0], (b64) =>
                    setProdForm({ ...prodForm, foto: b64 })
                  )
                }
              />
            </div>
            <button
              type="submit"
              className="w-full bg-[#FF6A00] text-white font-bold py-2.5 rounded-xl"
            >
              Salvar Produto
            </button>
          </form>
        </div>
      )}

      {/* ========== MODAL: USUÁRIO (ADMIN) ========== */}
      {userModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={saveUser}
            className="bg-[#171717] rounded-2xl w-full max-w-md p-5 space-y-3 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold">{editingUserId ? 'Editar Cadastro' : 'Novo Cadastro'}</h3>
              <button type="button" onClick={() => setUserModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <select
              className="w-full border rounded-lg px-3 py-2 text-sm"
              value={userForm.role}
              onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })}
            >
              <option value="CLIENT">Cliente</option>
              <option value="USER">Usuário</option>
              {userForm.role === 'ADMIN' && <option value="ADMIN">Administrador</option>}
            </select>
            <input
              required
              className="w-full border rounded-lg px-3 py-2 text-sm"
              placeholder="Nome"
              value={userForm.nome}
              onChange={(e) => setUserForm({ ...userForm, nome: e.target.value })}
            />
            <input
              required
              className="w-full border rounded-lg px-3 py-2 text-sm"
              placeholder="Documento (CPF/CNPJ)"
              value={userForm.documento}
              onChange={(e) => setUserForm({ ...userForm, documento: e.target.value })}
            />
            <input
              className="w-full border rounded-lg px-3 py-2 text-sm"
              placeholder="Telefone"
              value={userForm.telefone}
              onChange={(e) => setUserForm({ ...userForm, telefone: e.target.value })}
            />
            <button
              type="submit"
              className="w-full bg-[#FF6A00] text-white font-bold py-2.5 rounded-xl"
            >
              Salvar Cadastro
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
