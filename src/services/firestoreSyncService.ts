import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  writeBatch,
  runTransaction,
  onSnapshot,
  serverTimestamp,
  Unsubscribe,
  DocumentReference,
} from 'firebase/firestore';
import { auth, db, OperationType, handleFirestoreError } from '../firebase';
import { executeQuery, executeTransaction } from '../db/pgEngine';
import {
  OficinaConfig,
  Usuario,
  Cliente,
  Veiculo,
  OrdemServico,
  ItemOS,
  HistoricoStatus,
} from '../types';

export const MASTER_CLOUD_EMAILS = ['maxagencia10@gmail.com', 'maxagencia@gmail.com'];

export function isMasterCloudEmail(email?: string | null): boolean {
  if (!email) return false;
  return MASTER_CLOUD_EMAILS.includes(email.trim().toLowerCase());
}

export function sanitizeDocId(raw: string): string {
  const cleaned = String(raw || 'doc')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .slice(0, 128);
  return cleaned || 'doc_' + Date.now();
}

export function clampString(val: unknown, maxLen: number, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  const s = String(val);
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

export function sanitizeImageForCloud(val?: string | null): string {
  if (!val) return '';
  const str = String(val);
  // Respeita o limite do documento Firestore (1MB) e das regras de segurança
  if (str.length > 150000) {
    console.warn('Imagem excede limite seguro para sincronização em nuvem e foi omitida.');
    return '';
  }
  return str;
}

export function toInt(val: unknown, fallback = 0, min = 0, max = 10000000): number {
  const num = Math.round(Number(val));
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function toNum(val: unknown, fallback = 0): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return num;
}

let applyingRemoteSync = false;
let activeListeners: Unsubscribe[] = [];
const syncListenersTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function isApplyingCloudSync(): boolean {
  return applyingRemoteSync;
}

export function isCloudSyncActive(): boolean {
  return typeof window !== 'undefined' && Boolean(auth?.currentUser?.uid) && Boolean(db);
}

export function getCloudUserInfo() {
  if (typeof window === 'undefined' || !auth?.currentUser) return null;
  return {
    uid: auth.currentUser.uid,
    email: (auth.currentUser.email || '').trim().toLowerCase(),
    displayName: auth.currentUser.displayName || auth.currentUser.email || 'Usuário Google',
    emailVerified: Boolean(auth.currentUser.emailVerified),
    isMaster:
      Boolean(auth.currentUser.emailVerified) && isMasterCloudEmail(auth.currentUser.email),
  };
}

export function stopCloudSync(): void {
  for (const unsub of activeListeners) {
    try {
      unsub();
    } catch {
      // ignora erro no encerramento de listener
    }
  }
  activeListeners = [];
  for (const timer of syncListenersTimers.values()) {
    clearTimeout(timer);
  }
  syncListenersTimers.clear();
}

function dispatchCloudUpdatedEvent(oficinaId?: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('autoos:cloud-updated', { detail: { oficinaId: oficinaId || null } })
    );
  }
}

async function upsertDoc(
  ref: DocumentReference,
  createData: Record<string, any>,
  updateData: Record<string, any>,
  path: string
): Promise<void> {
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, { ...updateData, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        ...createData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// =========================================================================
// Builders Estritos (Compatíveis 100% com firestore.rules)
// =========================================================================
export function buildOficinaCloudPayload(
  oficina: OficinaConfig,
  ownerUid: string
): Record<string, any> {
  const id = sanitizeDocId(oficina.id);
  const statusValid = ['ATIVA', 'EM_TESTE', 'BLOQUEADA', 'CANCELADA'].includes(
    String(oficina.status_empresa || '')
  )
    ? oficina.status_empresa!
    : 'ATIVA';
  const planoValid = ['BRONZE', 'PRATA', 'OURO', 'PRO', 'ILIMITADO'].includes(
    String(oficina.plano || '')
  )
    ? oficina.plano!
    : 'PRO';

  return {
    id,
    ownerUid: clampString(ownerUid, 128, 'system'),
    slug: clampString(oficina.slug || id.toLowerCase(), 150, id.toLowerCase()),
    nome: clampString(oficina.nome || 'Minha Oficina', 255, 'Minha Oficina'),
    razao_social: clampString(oficina.razao_social || oficina.nome || '', 255),
    nome_fantasia: clampString(oficina.nome_fantasia || oficina.nome || '', 255),
    cnpj: clampString(oficina.cnpj || '', 40),
    telefone: clampString(oficina.telefone || '', 40),
    whatsapp: clampString(oficina.whatsapp || '', 40),
    email: clampString(oficina.email || '', 180),
    cep: clampString(oficina.cep || '', 20),
    logradouro: clampString(oficina.logradouro || '', 255),
    numero: clampString(oficina.numero || '', 40),
    complemento: clampString(oficina.complemento || '', 120),
    bairro: clampString(oficina.bairro || '', 120),
    cidade: clampString(oficina.cidade || '', 120),
    estado: clampString(oficina.estado || '', 10),
    logo: sanitizeImageForCloud(oficina.logo),
    logo_url: clampString(oficina.logo_url || '', 2000),
    banner_cabecalho: sanitizeImageForCloud(oficina.banner_cabecalho),
    cabecalho_fundo: sanitizeImageForCloud(oficina.cabecalho_fundo),
    cabecalho_logo: sanitizeImageForCloud(oficina.cabecalho_logo),
    cabecalho_escritas: sanitizeImageForCloud(oficina.cabecalho_escritas),
    modo_cabecalho: clampString(oficina.modo_cabecalho || 'composto', 40, 'composto'),
    texto_institucional: clampString(oficina.texto_institucional || '', 2000),
    texto_padrao_garantia: clampString(oficina.texto_padrao_garantia || '', 4000),
    texto_padrao_condicoes: clampString(oficina.texto_padrao_condicoes || '', 4000),
    condicoes_gerais: clampString(oficina.condicoes_gerais || '', 4000),
    status_empresa: statusValid,
    plano: planoValid,
    limite_os_mensal: toInt(oficina.limite_os_mensal || 500, 500, 1, 1000000),
    data_expiracao: clampString(oficina.data_expiracao || '', 50),
    responsavel_nome: clampString(oficina.responsavel_nome || '', 150),
    responsavel_contato: clampString(oficina.responsavel_contato || '', 100),
  };
}

export function buildUsuarioLojaCloudPayload(
  usuario: Usuario,
  oficinaId: string
): Record<string, any> {
  const id = sanitizeDocId(usuario.id);
  const ofId = sanitizeDocId(oficinaId || usuario.oficina_id || 'oficina_matriz');
  const perfilValid = usuario.perfil === 'ADMINISTRADOR' ? 'ADMINISTRADOR' : 'MECANICO';

  return {
    id,
    oficina_id: ofId,
    nome: clampString(usuario.nome || 'Usuário', 150, 'Usuário'),
    email: clampString((usuario.email || '').trim().toLowerCase(), 180, 'usuario@autoos.com'),
    telefone: clampString(usuario.telefone || '', 40),
    cep: clampString(usuario.cep || '', 20),
    logradouro: clampString(usuario.logradouro || '', 255),
    numero: clampString(usuario.numero || '', 40),
    bairro: clampString(usuario.bairro || '', 120),
    cidade: clampString(usuario.cidade || '', 120),
    estado: clampString(usuario.estado || '', 10),
    perfil: perfilValid,
    ativo: Boolean(usuario.ativo ?? true),
  };
}

export function buildClienteCloudPayload(
  cliente: Cliente,
  oficinaId: string
): Record<string, any> {
  return {
    id: sanitizeDocId(cliente.id),
    oficina_id: sanitizeDocId(oficinaId || cliente.oficina_id || 'oficina_matriz'),
    nome: clampString(cliente.nome || 'Cliente', 255, 'Cliente'),
    cpf_cnpj: clampString(cliente.cpf_cnpj || '', 40),
    telefone: clampString(cliente.telefone || '', 40),
    whatsapp: clampString(cliente.whatsapp || '', 40),
    email: clampString(cliente.email || '', 180),
    cep: clampString(cliente.cep || '', 20),
    logradouro: clampString(cliente.logradouro || '', 255),
    numero: clampString(cliente.numero || '', 40),
    complemento: clampString(cliente.complemento || '', 120),
    bairro: clampString(cliente.bairro || '', 120),
    cidade: clampString(cliente.cidade || '', 120),
    estado: clampString(cliente.estado || '', 10),
    created_at: clampString(cliente.created_at || new Date().toISOString(), 60),
    updated_at: clampString(cliente.updated_at || new Date().toISOString(), 60),
  };
}

export function buildVeiculoCloudPayload(
  veiculo: Veiculo,
  oficinaId: string
): Record<string, any> {
  return {
    id: sanitizeDocId(veiculo.id),
    oficina_id: sanitizeDocId(oficinaId),
    cliente_id: sanitizeDocId(veiculo.cliente_id),
    cliente_nome: clampString(veiculo.cliente_nome || '', 255),
    veiculo: clampString(veiculo.veiculo || 'Veículo', 150, 'Veículo'),
    marca: clampString(veiculo.marca || 'Marca', 100, 'Marca'),
    ano: toInt(veiculo.ano || new Date().getFullYear(), new Date().getFullYear(), 1900, 2100),
    cor: clampString(veiculo.cor || 'Prata', 60, 'Prata'),
    placa: clampString(veiculo.placa || 'SEM-PLACA', 25, 'SEM-PLACA'),
    quilometragem: toInt(veiculo.quilometragem || 0, 0, 0, 10000000),
    created_at: clampString(veiculo.created_at || new Date().toISOString(), 60),
    updated_at: clampString(veiculo.updated_at || new Date().toISOString(), 60),
  };
}

export function buildOrdemServicoCloudPayload(
  os: OrdemServico,
  oficinaId: string
): Record<string, any> {
  const validStatuses = [
    'ABERTA',
    'AGUARDANDO APROVAÇÃO',
    'APROVADA',
    'EM EXECUÇÃO',
    'CONCLUÍDA',
    'ENTREGUE',
    'CANCELADA',
  ];
  const status = validStatuses.includes(os.status) ? os.status : 'ABERTA';

  const itensSanitized = (os.itens || []).slice(0, 200).map((it) => ({
    id: sanitizeDocId(it.id),
    os_id: sanitizeDocId(os.id),
    tipo: it.tipo === 'PECA' ? 'PECA' : 'SERVICO',
    descricao: clampString(it.descricao || 'Serviço', 300, 'Serviço'),
    quantidade: toNum(it.quantidade || 1, 1),
    valor_unitario: toNum(it.valor_unitario || 0, 0),
    valor_total: toNum(it.valor_total || 0, 0),
  }));

  return {
    id: sanitizeDocId(os.id),
    oficina_id: sanitizeDocId(oficinaId || os.oficina_id || 'oficina_matriz'),
    numero: toInt(os.numero, 1, 1, 10000000),
    numero_formatado: clampString(os.numero_formatado || `OS Nº ${String(os.numero).padStart(6, '0')}`, 40),
    data: clampString(os.data || new Date().toISOString().slice(0, 10), 20),
    hora: clampString(os.hora || '08:00', 20),
    cliente_id: sanitizeDocId(os.cliente_id),
    veiculo_id: sanitizeDocId(os.veiculo_id),
    cliente_nome: clampString(os.cliente_nome || 'Cliente', 255, 'Cliente'),
    cliente_cpf_cnpj: clampString(os.cliente_cpf_cnpj || '', 40),
    cliente_telefone: clampString(os.cliente_telefone || '', 40),
    cliente_whatsapp: clampString(os.cliente_whatsapp || '', 40),
    cliente_email: clampString(os.cliente_email || '', 180),
    cliente_endereco: clampString(os.cliente_endereco || '', 400),
    cliente_cep: clampString(os.cliente_cep || '', 20),
    veiculo_modelo: clampString(os.veiculo_modelo || 'Veículo', 150, 'Veículo'),
    veiculo_marca: clampString(os.veiculo_marca || 'Marca', 100, 'Marca'),
    veiculo_ano: toInt(os.veiculo_ano || 2020, 2020, 1900, 2100),
    veiculo_cor: clampString(os.veiculo_cor || 'Prata', 60, 'Prata'),
    veiculo_placa: clampString(os.veiculo_placa || 'SEM-PLACA', 25, 'SEM-PLACA'),
    quilometragem: toInt(os.quilometragem || 0, 0, 0, 10000000),
    quilometragem_anterior: toInt(os.quilometragem_anterior || 0, 0, 0, 10000000),
    reclamacao_cliente: clampString(os.reclamacao_cliente || 'Avaliação geral', 5000, 'Avaliação geral'),
    diagnostico_avaliacao: clampString(os.diagnostico_avaliacao || '', 5000),
    itens: itensSanitized,
    subtotal: toNum(os.subtotal, 0),
    desconto: toNum(os.desconto, 0),
    acrescimo: toNum(os.acrescimo, 0),
    total: toNum(os.total, 0),
    forma_pagamento: clampString(os.forma_pagamento || 'Pix', 50, 'Pix'),
    observacoes: clampString(os.observacoes || '', 5000),
    garantia: clampString(os.garantia || '', 5000),
    status,
    motivo_cancelamento: clampString(os.motivo_cancelamento || '', 2000),
    cancelado_por_usuario: clampString(os.cancelado_por_usuario || '', 150),
    data_cancelamento: clampString(os.data_cancelamento || '', 60),
    usuario_responsavel_id: clampString(os.usuario_responsavel_id || '', 128),
    usuario_responsavel_nome: clampString(os.usuario_responsavel_nome || 'Responsável', 150, 'Responsável'),
    created_at: clampString(os.created_at || new Date().toISOString(), 60),
    updated_at: clampString(os.updated_at || new Date().toISOString(), 60),
  };
}

export function buildItemOSCloudPayload(item: ItemOS, osId: string): Record<string, any> {
  return {
    id: sanitizeDocId(item.id),
    os_id: sanitizeDocId(osId),
    tipo: item.tipo === 'PECA' ? 'PECA' : 'SERVICO',
    descricao: clampString(item.descricao || 'Item', 300, 'Item'),
    quantidade: Math.max(0.01, toNum(item.quantidade || 1, 1)),
    valor_unitario: toNum(item.valor_unitario || 0, 0),
    valor_total: toNum(item.valor_total || 0, 0),
  };
}

export function buildHistoricoCloudPayload(
  hist: HistoricoStatus,
  osId: string
): Record<string, any> {
  return {
    id: sanitizeDocId(hist.id),
    os_id: sanitizeDocId(osId),
    status_anterior: clampString(hist.status_anterior || 'INÍCIO', 50, 'INÍCIO'),
    status_novo: clampString(hist.status_novo || 'ABERTA', 50, 'ABERTA'),
    usuario_id: clampString(hist.usuario_id || '', 128),
    usuario_nome: clampString(hist.usuario_nome || 'Sistema', 150, 'Sistema'),
    motivo: clampString(hist.motivo || '', 2000),
    data_hora: clampString(hist.data_hora || new Date().toISOString(), 60),
  };
}

// =========================================================================
// Controle Sequencial Atômico Multi-Máquina para Ordens de Serviço
// =========================================================================
export async function allocateNextCloudOsNumero(
  oficinaId: string,
  localMaxNumero: number
): Promise<number | null> {
  if (!isCloudSyncActive()) return null;
  const ofId = sanitizeDocId(oficinaId || 'oficina_matriz');
  const counterRef = doc(db, 'oficinas', ofId, 'meta', 'counters');
  const path = `oficinas/${ofId}/meta/counters`;

  try {
    const allocated = await runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      const currentCloud = snap.exists() ? toInt(snap.data().nextNumero, 1, 1) : 1;
      const numToAllocate = Math.max(currentCloud, localMaxNumero + 1);
      tx.set(counterRef, {
        nextNumero: numToAllocate + 1,
        updatedAt: serverTimestamp(),
      });
      return numToAllocate;
    });
    return allocated;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// =========================================================================
// Write-Through Hooks (Chamados pelos Repositórios PGlite no Navegador)
// =========================================================================
export async function syncPushOficina(oficina: OficinaConfig): Promise<void> {
  if (!isCloudSyncActive() || applyingRemoteSync) return;
  const info = getCloudUserInfo();
  if (!info) return;

  const ofId = sanitizeDocId(oficina.id);
  const ofRef = doc(db, 'oficinas', ofId);
  const path = `oficinas/${ofId}`;

  try {
    const snap = await getDoc(ofRef);
    if (!snap.exists()) {
      const payload = buildOficinaCloudPayload(oficina, info.uid);
      if (info.isMaster) {
        await setDoc(ofRef, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const batch = writeBatch(db);
        batch.set(ofRef, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'oficinas', ofId, 'membros', info.uid), {
          uid: info.uid,
          oficinaId: ofId,
          email: info.email,
          nome: info.displayName,
          perfil: 'ADMINISTRADOR',
          ativo: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      }
    } else {
      const existingData = snap.data();
      const ownerUid = String(existingData.ownerUid || info.uid);
      const payload = buildOficinaCloudPayload(oficina, ownerUid);
      const updateFields: Record<string, any> = {
        nome: payload.nome,
        razao_social: payload.razao_social,
        nome_fantasia: payload.nome_fantasia,
        cnpj: payload.cnpj,
        telefone: payload.telefone,
        whatsapp: payload.whatsapp,
        email: payload.email,
        cep: payload.cep,
        logradouro: payload.logradouro,
        numero: payload.numero,
        complemento: payload.complemento,
        bairro: payload.bairro,
        cidade: payload.cidade,
        estado: payload.estado,
        logo: payload.logo,
        logo_url: payload.logo_url,
        banner_cabecalho: payload.banner_cabecalho,
        cabecalho_fundo: payload.cabecalho_fundo,
        cabecalho_logo: payload.cabecalho_logo,
        cabecalho_escritas: payload.cabecalho_escritas,
        modo_cabecalho: payload.modo_cabecalho,
        texto_institucional: payload.texto_institucional,
        texto_padrao_garantia: payload.texto_padrao_garantia,
        texto_padrao_condicoes: payload.texto_padrao_condicoes,
        condicoes_gerais: payload.condicoes_gerais,
        slug: payload.slug,
        responsavel_nome: payload.responsavel_nome,
        responsavel_contato: payload.responsavel_contato,
        updatedAt: serverTimestamp(),
      };
      if (info.isMaster) {
        updateFields.status_empresa = payload.status_empresa;
        updateFields.plano = payload.plano;
        updateFields.limite_os_mensal = payload.limite_os_mensal;
        updateFields.data_expiracao = payload.data_expiracao;
      }
      await updateDoc(ofRef, updateFields);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncDeleteOficina(oficinaId: string): Promise<void> {
  if (!isCloudSyncActive() || applyingRemoteSync) return;
  const ofId = sanitizeDocId(oficinaId);
  try {
    await deleteDoc(doc(db, 'oficinas', ofId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `oficinas/${ofId}`);
  }
}

export async function syncPushUsuario(
  usuario: Usuario,
  oficinaMeta?: { nome?: string; slug?: string }
): Promise<void> {
  if (!isCloudSyncActive() || applyingRemoteSync) return;
  if (usuario.perfil === 'SUPERADMIN') return; // SuperAdmin é autenticado via Google + /admins

  const ofId = sanitizeDocId(usuario.oficina_id || 'oficina_matriz');
  const uId = sanitizeDocId(usuario.id);
  const emailLower = (usuario.email || '').trim().toLowerCase();
  if (!emailLower) return;

  const userRef = doc(db, 'oficinas', ofId, 'usuarios_loja', uId);
  const payload = buildUsuarioLojaCloudPayload(usuario, ofId);
  await upsertDoc(userRef, payload, payload, `oficinas/${ofId}/usuarios_loja/${uId}`);

  // Cria/atualiza convite nominal + índice de descoberta por e-mail para login Google em outra máquina
  const conviteId = sanitizeDocId(`inv_${uId}`);
  const conviteRef = doc(db, 'oficinas', ofId, 'convites', conviteId);
  const convitePath = `oficinas/${ofId}/convites/${conviteId}`;

  try {
    const convSnap = await getDoc(conviteRef);
    const perfilValid = usuario.perfil === 'ADMINISTRADOR' ? 'ADMINISTRADOR' : 'MECANICO';
    if (convSnap.exists()) {
      await updateDoc(conviteRef, {
        email: emailLower,
        nome: payload.nome,
        perfil: perfilValid,
        ativo: Boolean(usuario.ativo ?? true),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(conviteRef, {
        id: conviteId,
        oficinaId: ofId,
        email: emailLower,
        nome: payload.nome,
        perfil: perfilValid,
        ativo: Boolean(usuario.ativo ?? true),
        claimedByUid: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const linkId = sanitizeDocId(`lnk_${ofId}_${uId}`);
    const linkRef = doc(db, 'user_oficina_links', linkId);
    const linkData = {
      id: linkId,
      email: emailLower,
      oficinaId: ofId,
      oficinaNome: clampString(oficinaMeta?.nome || 'Oficina AutoOS', 255, 'Oficina AutoOS'),
      slug: clampString(oficinaMeta?.slug || '', 150),
      conviteId,
      perfil: perfilValid,
      ativo: Boolean(usuario.ativo ?? true),
    };
    await upsertDoc(linkRef, linkData, linkData, `user_oficina_links/${linkId}`);

    // Propaga atualização de perfil/ativo para membros já autenticados dessa oficina
    try {
      const membrosSnap = await getDocs(
        query(collection(db, 'oficinas', ofId, 'membros'), where('email', '==', emailLower), limit(5))
      );
      for (const mDoc of membrosSnap.docs) {
        await updateDoc(mDoc.ref, {
          nome: payload.nome,
          perfil: perfilValid,
          ativo: Boolean(usuario.ativo ?? true),
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Somente admins/superadmins atualizam membros; falhas de permissão são ignoradas se mecânico
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, convitePath);
  }
}

export async function syncDeleteUsuario(oficinaId: string, usuarioId: string): Promise<void> {
  if (!isCloudSyncActive() || applyingRemoteSync) return;
  const ofId = sanitizeDocId(oficinaId);
  const uId = sanitizeDocId(usuarioId);
  try {
    await deleteDoc(doc(db, 'oficinas', ofId, 'usuarios_loja', uId));
    await deleteDoc(doc(db, 'oficinas', ofId, 'convites', sanitizeDocId(`inv_${uId}`))).catch(
      () => {}
    );
    await deleteDoc(doc(db, 'user_oficina_links', sanitizeDocId(`lnk_${ofId}_${uId}`))).catch(
      () => {}
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `oficinas/${ofId}/usuarios_loja/${uId}`);
  }
}

export async function syncPushCliente(cliente: Cliente): Promise<void> {
  if (!isCloudSyncActive() || applyingRemoteSync) return;
  const ofId = sanitizeDocId(cliente.oficina_id || 'oficina_matriz');
  const cliId = sanitizeDocId(cliente.id);
  const payload = buildClienteCloudPayload(cliente, ofId);
  await upsertDoc(
    doc(db, 'oficinas', ofId, 'clientes', cliId),
    payload,
    payload,
    `oficinas/${ofId}/clientes/${cliId}`
  );
}

export async function syncDeleteCliente(oficinaId: string, clienteId: string): Promise<void> {
  if (!isCloudSyncActive() || applyingRemoteSync) return;
  const ofId = sanitizeDocId(oficinaId);
  const cliId = sanitizeDocId(clienteId);
  try {
    await deleteDoc(doc(db, 'oficinas', ofId, 'clientes', cliId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `oficinas/${ofId}/clientes/${cliId}`);
  }
}

export async function syncPushVeiculo(veiculo: Veiculo, oficinaId: string): Promise<void> {
  if (!isCloudSyncActive() || applyingRemoteSync) return;
  const ofId = sanitizeDocId(oficinaId || 'oficina_matriz');
  const vId = sanitizeDocId(veiculo.id);
  const payload = buildVeiculoCloudPayload(veiculo, ofId);
  await upsertDoc(
    doc(db, 'oficinas', ofId, 'veiculos', vId),
    payload,
    payload,
    `oficinas/${ofId}/veiculos/${vId}`
  );
}

export async function syncDeleteVeiculo(oficinaId: string, veiculoId: string): Promise<void> {
  if (!isCloudSyncActive() || applyingRemoteSync) return;
  const ofId = sanitizeDocId(oficinaId);
  const vId = sanitizeDocId(veiculoId);
  try {
    await deleteDoc(doc(db, 'oficinas', ofId, 'veiculos', vId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `oficinas/${ofId}/veiculos/${vId}`);
  }
}

export async function syncPushOrdemServico(os: OrdemServico): Promise<void> {
  if (!isCloudSyncActive() || applyingRemoteSync) return;
  const ofId = sanitizeDocId(os.oficina_id || 'oficina_matriz');
  const osId = sanitizeDocId(os.id);
  const osRef = doc(db, 'oficinas', ofId, 'ordens_servico', osId);
  const payload = buildOrdemServicoCloudPayload(os, ofId);

  // Na atualização, não alterar 'numero' para respeitar imutabilidade das regras
  const updatePayload = { ...payload };
  delete updatePayload.numero;

  await upsertDoc(osRef, payload, updatePayload, `oficinas/${ofId}/ordens_servico/${osId}`);

  // Sincroniza subcoleção de itens
  for (const item of os.itens || []) {
    const itemId = sanitizeDocId(item.id);
    const itemPayload = buildItemOSCloudPayload(item, osId);
    await upsertDoc(
      doc(db, 'oficinas', ofId, 'ordens_servico', osId, 'itens', itemId),
      itemPayload,
      itemPayload,
      `oficinas/${ofId}/ordens_servico/${osId}/itens/${itemId}`
    );
  }
}

export async function syncPushHistoricoStatus(
  oficinaId: string,
  hist: HistoricoStatus
): Promise<void> {
  if (!isCloudSyncActive() || applyingRemoteSync) return;
  const ofId = sanitizeDocId(oficinaId || 'oficina_matriz');
  const osId = sanitizeDocId(hist.os_id);
  const hId = sanitizeDocId(hist.id);
  const hRef = doc(db, 'oficinas', ofId, 'ordens_servico', osId, 'historico', hId);
  const path = `oficinas/${ofId}/ordens_servico/${osId}/historico/${hId}`;

  try {
    const snap = await getDoc(hRef);
    if (!snap.exists()) {
      const payload = buildHistoricoCloudPayload(hist, osId);
      await setDoc(hRef, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function syncDeleteOrdemServico(oficinaId: string, osId: string): Promise<void> {
  if (!isCloudSyncActive() || applyingRemoteSync) return;
  const ofId = sanitizeDocId(oficinaId);
  const oId = sanitizeDocId(osId);
  try {
    await deleteDoc(doc(db, 'oficinas', ofId, 'ordens_servico', oId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `oficinas/${ofId}/ordens_servico/${oId}`);
  }
}

// =========================================================================
// Aplicação Segura no PGlite (Sem Loop de Escrita)
// =========================================================================
async function applyCloudOficinaBundleToPglite(
  bundle: {
    oficina: OficinaConfig;
    usuarios: Usuario[];
    clientes: Cliente[];
    veiculos: Veiculo[];
    ordens: OrdemServico[];
    historicos: HistoricoStatus[];
  },
  options?: {
    reconcileUsers?: boolean;
    reconcileClientes?: boolean;
    reconcileVeiculos?: boolean;
    reconcileOrdens?: boolean;
    purgeOtherOficinas?: boolean;
  }
): Promise<void> {
  applyingRemoteSync = true;
  try {
    await executeTransaction(async (tx) => {
      const o = bundle.oficina;
      const now = new Date().toISOString();

      if (options?.purgeOtherOficinas) {
        await tx.command(
          'DELETE FROM historico_status WHERE os_id IN (SELECT id FROM ordens_servico WHERE oficina_id != $1)',
          [o.id]
        );
        await tx.command(
          'DELETE FROM itens_os WHERE os_id IN (SELECT id FROM ordens_servico WHERE oficina_id != $1)',
          [o.id]
        );
        await tx.command('DELETE FROM ordens_servico WHERE oficina_id != $1', [o.id]);
        await tx.command(
          'DELETE FROM veiculos WHERE cliente_id IN (SELECT id FROM clientes WHERE oficina_id != $1)',
          [o.id]
        );
        await tx.command('DELETE FROM clientes WHERE oficina_id != $1', [o.id]);
        await tx.command(
          "DELETE FROM usuarios WHERE oficina_id != $1 AND perfil != 'SUPERADMIN'",
          [o.id]
        );
        await tx.command('DELETE FROM oficina WHERE id != $1', [o.id]);
      }

      // Evita violação de UNIQUE(slug) caso outro registro local possua o mesmo slug
      await tx.command(
        'UPDATE oficina SET slug = $1 WHERE LOWER(slug) = LOWER($2) AND id != $3',
        [
          `${(o.slug || o.id).slice(0, 90)}-${Date.now().toString(36).slice(-4)}`,
          o.slug || o.id,
          o.id,
        ]
      );

      await tx.command(
        `INSERT INTO oficina (
          id, slug, nome, razao_social, nome_fantasia, cnpj, telefone, whatsapp, email,
          cep, logradouro, numero, complemento, bairro, cidade, estado, logo,
          banner_cabecalho, cabecalho_fundo, cabecalho_logo, cabecalho_escritas,
          modo_cabecalho, texto_institucional, texto_padrao_garantia, texto_padrao_condicoes,
          status_empresa, plano, limite_os_mensal, data_expiracao, responsavel_nome, responsavel_contato,
          created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
          $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33
        )
        ON CONFLICT (id) DO UPDATE SET
          slug = EXCLUDED.slug,
          nome = EXCLUDED.nome,
          razao_social = EXCLUDED.razao_social,
          nome_fantasia = EXCLUDED.nome_fantasia,
          cnpj = EXCLUDED.cnpj,
          telefone = EXCLUDED.telefone,
          whatsapp = EXCLUDED.whatsapp,
          email = EXCLUDED.email,
          cep = EXCLUDED.cep,
          logradouro = EXCLUDED.logradouro,
          numero = EXCLUDED.numero,
          complemento = EXCLUDED.complemento,
          bairro = EXCLUDED.bairro,
          cidade = EXCLUDED.cidade,
          estado = EXCLUDED.estado,
          logo = COALESCE(NULLIF(EXCLUDED.logo, ''), oficina.logo),
          banner_cabecalho = COALESCE(NULLIF(EXCLUDED.banner_cabecalho, ''), oficina.banner_cabecalho),
          cabecalho_fundo = COALESCE(NULLIF(EXCLUDED.cabecalho_fundo, ''), oficina.cabecalho_fundo),
          cabecalho_logo = COALESCE(NULLIF(EXCLUDED.cabecalho_logo, ''), oficina.cabecalho_logo),
          cabecalho_escritas = COALESCE(NULLIF(EXCLUDED.cabecalho_escritas, ''), oficina.cabecalho_escritas),
          modo_cabecalho = EXCLUDED.modo_cabecalho,
          texto_institucional = EXCLUDED.texto_institucional,
          texto_padrao_garantia = EXCLUDED.texto_padrao_garantia,
          texto_padrao_condicoes = EXCLUDED.texto_padrao_condicoes,
          status_empresa = EXCLUDED.status_empresa,
          plano = EXCLUDED.plano,
          limite_os_mensal = EXCLUDED.limite_os_mensal,
          data_expiracao = EXCLUDED.data_expiracao,
          responsavel_nome = EXCLUDED.responsavel_nome,
          responsavel_contato = EXCLUDED.responsavel_contato,
          updated_at = EXCLUDED.updated_at`,
        [
          o.id,
          o.slug || o.id,
          o.nome,
          o.razao_social || o.nome,
          o.nome_fantasia || o.nome,
          o.cnpj || '',
          o.telefone || '',
          o.whatsapp || '',
          o.email || '',
          o.cep || '',
          o.logradouro || '',
          o.numero || '',
          o.complemento || '',
          o.bairro || '',
          o.cidade || '',
          o.estado || '',
          o.logo || '',
          o.banner_cabecalho || '',
          o.cabecalho_fundo || '',
          o.cabecalho_logo || '',
          o.cabecalho_escritas || '',
          o.modo_cabecalho || 'composto',
          o.texto_institucional || '',
          o.texto_padrao_garantia || '',
          o.texto_padrao_condicoes || '',
          o.status_empresa || 'ATIVA',
          o.plano || 'PRO',
          Number(o.limite_os_mensal) || 500,
          o.data_expiracao || '',
          o.responsavel_nome || '',
          o.responsavel_contato || '',
          o.created_at || now,
          now,
        ]
      );

      for (const u of bundle.usuarios) {
        await tx.command(
          'DELETE FROM usuarios WHERE LOWER(email) = LOWER($1) AND id != $2',
          [u.email.toLowerCase(), u.id]
        );
        await tx.command(
          `INSERT INTO usuarios (
            id, oficina_id, nome, email, senha, telefone, cep, logradouro, numero, bairro,
            cidade, estado, perfil, ativo, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
          ON CONFLICT (id) DO UPDATE SET
            oficina_id = EXCLUDED.oficina_id,
            nome = EXCLUDED.nome,
            email = EXCLUDED.email,
            telefone = EXCLUDED.telefone,
            cep = EXCLUDED.cep,
            logradouro = EXCLUDED.logradouro,
            numero = EXCLUDED.numero,
            bairro = EXCLUDED.bairro,
            cidade = EXCLUDED.cidade,
            estado = EXCLUDED.estado,
            perfil = EXCLUDED.perfil,
            ativo = EXCLUDED.ativo,
            updated_at = EXCLUDED.updated_at`,
          [
            u.id,
            u.oficina_id || o.id,
            u.nome,
            u.email.toLowerCase(),
            u.senha || 'google-cloud-auth',
            u.telefone || '',
            u.cep || '',
            u.logradouro || '',
            u.numero || '',
            u.bairro || '',
            u.cidade || '',
            u.estado || '',
            u.perfil,
            u.ativo ?? true,
            u.created_at || now,
            now,
          ]
        );
      }

      for (const c of bundle.clientes) {
        await tx.command(
          `INSERT INTO clientes (
            id, oficina_id, nome, cpf_cnpj, telefone, whatsapp, email, cep, logradouro,
            numero, complemento, bairro, cidade, estado, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
          ON CONFLICT (id) DO UPDATE SET
            nome = EXCLUDED.nome,
            cpf_cnpj = EXCLUDED.cpf_cnpj,
            telefone = EXCLUDED.telefone,
            whatsapp = EXCLUDED.whatsapp,
            email = EXCLUDED.email,
            cep = EXCLUDED.cep,
            logradouro = EXCLUDED.logradouro,
            numero = EXCLUDED.numero,
            complemento = EXCLUDED.complemento,
            bairro = EXCLUDED.bairro,
            cidade = EXCLUDED.cidade,
            estado = EXCLUDED.estado,
            updated_at = EXCLUDED.updated_at`,
          [
            c.id,
            c.oficina_id || o.id,
            c.nome,
            c.cpf_cnpj || '',
            c.telefone || '',
            c.whatsapp || '',
            c.email || '',
            c.cep || '',
            c.logradouro || '',
            c.numero || '',
            c.complemento || '',
            c.bairro || '',
            c.cidade || '',
            c.estado || '',
            c.created_at || now,
            c.updated_at || now,
          ]
        );
      }

      for (const v of bundle.veiculos) {
        await tx.command(
          `INSERT INTO veiculos (
            id, cliente_id, veiculo, marca, ano, cor, placa, quilometragem, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          ON CONFLICT (id) DO UPDATE SET
            cliente_id = EXCLUDED.cliente_id,
            veiculo = EXCLUDED.veiculo,
            marca = EXCLUDED.marca,
            ano = EXCLUDED.ano,
            cor = EXCLUDED.cor,
            placa = EXCLUDED.placa,
            quilometragem = EXCLUDED.quilometragem,
            updated_at = EXCLUDED.updated_at`,
          [
            v.id,
            v.cliente_id,
            v.veiculo,
            v.marca,
            Number(v.ano),
            v.cor,
            v.placa,
            Number(v.quilometragem) || 0,
            v.created_at || now,
            v.updated_at || now,
          ]
        );
      }

      for (const os of bundle.ordens) {
        // Evita colisão de UNIQUE(numero) caso exista outro registro com mesmo número em máquinas antigas
        const numConflict = await tx.query<{ id: string }>(
          'SELECT id FROM ordens_servico WHERE numero = $1 AND id != $2',
          [Number(os.numero), os.id]
        );
        let numeroFinal = Number(os.numero);
        let formatadoFinal = os.numero_formatado;
        if (numConflict.length > 0) {
          const maxRows = await tx.query<{ max_num: number | null }>(
            'SELECT MAX(numero) as max_num FROM ordens_servico'
          );
          numeroFinal = (maxRows[0]?.max_num || 0) + 1;
          formatadoFinal = `OS Nº ${String(numeroFinal).padStart(6, '0')}`;
        }

        await tx.command(
          `INSERT INTO ordens_servico (
            id, oficina_id, numero, numero_formatado, data, hora, cliente_id, veiculo_id,
            cliente_nome, cliente_cpf_cnpj, cliente_telefone, cliente_whatsapp, cliente_email,
            cliente_endereco, cliente_cep, veiculo_modelo, veiculo_marca, veiculo_ano,
            veiculo_cor, veiculo_placa, quilometragem, quilometragem_anterior,
            reclamacao_cliente, diagnostico_avaliacao, subtotal, desconto, acrescimo,
            total, forma_pagamento, observacoes, garantia, status,
            motivo_cancelamento, cancelado_por_usuario, data_cancelamento,
            usuario_responsavel_id, usuario_responsavel_nome, created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
            $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37, $38, $39
          )
          ON CONFLICT (id) DO UPDATE SET
            cliente_nome = EXCLUDED.cliente_nome,
            veiculo_modelo = EXCLUDED.veiculo_modelo,
            veiculo_placa = EXCLUDED.veiculo_placa,
            quilometragem = EXCLUDED.quilometragem,
            reclamacao_cliente = EXCLUDED.reclamacao_cliente,
            diagnostico_avaliacao = EXCLUDED.diagnostico_avaliacao,
            subtotal = EXCLUDED.subtotal,
            desconto = EXCLUDED.desconto,
            acrescimo = EXCLUDED.acrescimo,
            total = EXCLUDED.total,
            forma_pagamento = EXCLUDED.forma_pagamento,
            observacoes = EXCLUDED.observacoes,
            garantia = EXCLUDED.garantia,
            status = EXCLUDED.status,
            motivo_cancelamento = EXCLUDED.motivo_cancelamento,
            cancelado_por_usuario = EXCLUDED.cancelado_por_usuario,
            data_cancelamento = EXCLUDED.data_cancelamento,
            updated_at = EXCLUDED.updated_at`,
          [
            os.id,
            os.oficina_id || o.id,
            numeroFinal,
            formatadoFinal,
            os.data || '',
            os.hora || '',
            os.cliente_id,
            os.veiculo_id,
            os.cliente_nome,
            os.cliente_cpf_cnpj || '',
            os.cliente_telefone || '',
            os.cliente_whatsapp || '',
            os.cliente_email || '',
            os.cliente_endereco || '',
            os.cliente_cep || '',
            os.veiculo_modelo,
            os.veiculo_marca,
            Number(os.veiculo_ano),
            os.veiculo_cor,
            os.veiculo_placa,
            Number(os.quilometragem) || 0,
            Number(os.quilometragem_anterior) || 0,
            os.reclamacao_cliente,
            os.diagnostico_avaliacao || '',
            Number(os.subtotal) || 0,
            Number(os.desconto) || 0,
            Number(os.acrescimo) || 0,
            Number(os.total) || 0,
            os.forma_pagamento || 'Pix',
            os.observacoes || '',
            os.garantia || '',
            os.status || 'ABERTA',
            os.motivo_cancelamento || null,
            os.cancelado_por_usuario || null,
            os.data_cancelamento || null,
            os.usuario_responsavel_id || null,
            os.usuario_responsavel_nome || '',
            os.created_at || now,
            os.updated_at || now,
          ]
        );

        await tx.command('DELETE FROM itens_os WHERE os_id = $1', [os.id]);
        for (const it of os.itens || []) {
          await tx.command(
            `INSERT INTO itens_os (id, os_id, tipo, descricao, quantidade, valor_unitario, valor_total)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (id) DO UPDATE SET
               tipo = EXCLUDED.tipo,
               descricao = EXCLUDED.descricao,
               quantidade = EXCLUDED.quantidade,
               valor_unitario = EXCLUDED.valor_unitario,
               valor_total = EXCLUDED.valor_total`,
            [
              it.id,
              os.id,
              it.tipo,
              it.descricao,
              Number(it.quantidade) || 1,
              Number(it.valor_unitario) || 0,
              Number(it.valor_total) || 0,
            ]
          );
        }
      }

      for (const h of bundle.historicos) {
        await tx.command(
          `INSERT INTO historico_status (
            id, os_id, status_anterior, status_novo, usuario_id, usuario_nome, motivo, data_hora
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          ON CONFLICT (id) DO NOTHING`,
          [
            h.id,
            h.os_id,
            h.status_anterior,
            h.status_novo,
            h.usuario_id || null,
            h.usuario_nome,
            h.motivo || null,
            h.data_hora || now,
          ]
        );
      }

      // Reconcilia exclusões remotas apenas quando solicitado pela sincronização em tempo real
      if (options?.reconcileOrdens) {
        const cloudOsIds = new Set(bundle.ordens.map((item) => item.id));
        const localOsRows = await tx.query<{ id: string }>(
          'SELECT id FROM ordens_servico WHERE oficina_id = $1',
          [o.id]
        );
        for (const row of localOsRows) {
          if (!cloudOsIds.has(row.id)) {
            await tx.command('DELETE FROM historico_status WHERE os_id = $1', [row.id]);
            await tx.command('DELETE FROM itens_os WHERE os_id = $1', [row.id]);
            await tx.command('DELETE FROM ordens_servico WHERE id = $1', [row.id]);
          }
        }
      }

      if (options?.reconcileVeiculos) {
        const cloudVeicIds = new Set(bundle.veiculos.map((v) => v.id));
        const localVeicRows = await tx.query<{ id: string }>(
          'SELECT v.id FROM veiculos v JOIN clientes c ON c.id = v.cliente_id WHERE c.oficina_id = $1',
          [o.id]
        );
        for (const row of localVeicRows) {
          if (!cloudVeicIds.has(row.id)) {
            await tx.command(
              'DELETE FROM veiculos WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM ordens_servico WHERE veiculo_id = $1)',
              [row.id]
            );
          }
        }
      }

      if (options?.reconcileClientes) {
        const cloudCliIds = new Set(bundle.clientes.map((c) => c.id));
        const localCliRows = await tx.query<{ id: string }>(
          'SELECT id FROM clientes WHERE oficina_id = $1',
          [o.id]
        );
        for (const row of localCliRows) {
          if (!cloudCliIds.has(row.id)) {
            await tx.command(
              'DELETE FROM clientes WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM veiculos WHERE cliente_id = $1) AND NOT EXISTS (SELECT 1 FROM ordens_servico WHERE cliente_id = $1)',
              [row.id]
            );
          }
        }
      }

      if (options?.reconcileUsers) {
        const cloudUserIds = new Set(bundle.usuarios.map((u) => u.id));
        const localUserRows = await tx.query<{ id: string }>(
          "SELECT id FROM usuarios WHERE oficina_id = $1 AND perfil != 'SUPERADMIN'",
          [o.id]
        );
        for (const row of localUserRows) {
          if (!cloudUserIds.has(row.id)) {
            await tx.command('DELETE FROM usuarios WHERE id = $1', [row.id]);
          }
        }
      }
    });
  } finally {
    applyingRemoteSync = false;
  }
}

export async function pullOficinaFromCloud(
  oficinaId: string,
  reconcileDeletions = false,
  purgeOtherOficinas = false
): Promise<OficinaConfig | null> {
  if (!isCloudSyncActive()) return null;
  const ofId = sanitizeDocId(oficinaId);
  const ofPath = `oficinas/${ofId}`;

  try {
    const ofSnap = await getDoc(doc(db, 'oficinas', ofId));
    if (!ofSnap.exists()) return null;
    const oficinaData = ofSnap.data() as OficinaConfig;

    const [usersSnap, cliSnap, veicSnap, osSnap] = await Promise.all([
      getDocs(query(collection(db, 'oficinas', ofId, 'usuarios_loja'), limit(100))),
      getDocs(query(collection(db, 'oficinas', ofId, 'clientes'), limit(1000))),
      getDocs(query(collection(db, 'oficinas', ofId, 'veiculos'), limit(1000))),
      getDocs(query(collection(db, 'oficinas', ofId, 'ordens_servico'), limit(500))),
    ]);

    const usuarios = usersSnap.docs.map((d) => d.data() as Usuario);
    const clientes = cliSnap.docs.map((d) => d.data() as Cliente);
    const veiculos = veicSnap.docs.map((d) => d.data() as Veiculo);
    const ordens = osSnap.docs.map((d) => d.data() as OrdemServico);

    const historicos: HistoricoStatus[] = [];
    const sliceOrdens = ordens.slice(0, 200);
    for (let i = 0; i < sliceOrdens.length; i += 20) {
      const chunk = sliceOrdens.slice(i, i + 20);
      const snaps = await Promise.all(
        chunk.map((os) =>
          getDocs(
            query(
              collection(db, 'oficinas', ofId, 'ordens_servico', os.id, 'historico'),
              limit(50)
            )
          )
        )
      );
      for (const histSnap of snaps) {
        histSnap.forEach((h) => historicos.push(h.data() as HistoricoStatus));
      }
    }

    await applyCloudOficinaBundleToPglite(
      {
        oficina: oficinaData,
        usuarios,
        clientes,
        veiculos,
        ordens,
        historicos,
      },
      reconcileDeletions
        ? {
            reconcileUsers: usuarios.length < 100,
            reconcileClientes: clientes.length < 1000,
            reconcileVeiculos: veiculos.length < 1000,
            reconcileOrdens: ordens.length < 500,
            purgeOtherOficinas,
          }
        : purgeOtherOficinas
        ? { purgeOtherOficinas: true }
        : undefined
    );

    dispatchCloudUpdatedEvent(ofId);
    return oficinaData;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, ofPath);
  }
}

export async function pushLocalOficinaBundleToCloud(
  oficina: OficinaConfig
): Promise<void> {
  if (!isCloudSyncActive()) return;
  const ofId = sanitizeDocId(oficina.id);

  await syncPushOficina(oficina);

  const [usuarios, clientes, veiculos, ordens, itens, historicos] = await Promise.all([
    executeQuery<Usuario>("SELECT * FROM usuarios WHERE oficina_id = $1 AND perfil != 'SUPERADMIN'", [oficina.id]),
    executeQuery<Cliente>('SELECT * FROM clientes WHERE oficina_id = $1', [oficina.id]),
    executeQuery<Veiculo>(
      'SELECT v.* FROM veiculos v JOIN clientes c ON c.id = v.cliente_id WHERE c.oficina_id = $1',
      [oficina.id]
    ),
    executeQuery<OrdemServico>('SELECT * FROM ordens_servico WHERE oficina_id = $1', [oficina.id]),
    executeQuery<ItemOS>(
      'SELECT i.* FROM itens_os i JOIN ordens_servico o ON o.id = i.os_id WHERE o.oficina_id = $1',
      [oficina.id]
    ),
    executeQuery<HistoricoStatus>(
      'SELECT h.* FROM historico_status h JOIN ordens_servico o ON o.id = h.os_id WHERE o.oficina_id = $1',
      [oficina.id]
    ),
  ]);

  for (const u of usuarios) {
    await syncPushUsuario(u, { nome: oficina.nome, slug: oficina.slug });
  }
  for (const c of clientes) {
    await syncPushCliente({ ...c, oficina_id: ofId });
  }
  for (const v of veiculos) {
    await syncPushVeiculo(v, ofId);
  }

  let maxNum = 0;
  for (const os of ordens) {
    maxNum = Math.max(maxNum, Number(os.numero) || 0);
    const osItens = itens.filter((i) => i.os_id === os.id);
    await syncPushOrdemServico({ ...os, oficina_id: ofId, itens: osItens });
  }
  for (const h of historicos) {
    await syncPushHistoricoStatus(ofId, h);
  }

  if (maxNum > 0) {
    try {
      const counterRef = doc(db, 'oficinas', ofId, 'meta', 'counters');
      const snap = await getDoc(counterRef);
      const current = snap.exists() ? toInt(snap.data().nextNumero, 1, 1) : 1;
      if (maxNum + 1 > current) {
        await setDoc(counterRef, { nextNumero: maxNum + 1, updatedAt: serverTimestamp() });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `oficinas/${ofId}/meta/counters`);
    }
  }
}

export function startRealtimeCloudSync(oficinaIds: string[], singleShopPurge = false): void {
  stopCloudSync();
  if (!isCloudSyncActive() || oficinaIds.length === 0) return;

  const uniqueIds = Array.from(new Set(oficinaIds.map(sanitizeDocId))).slice(0, 15);
  const debounceRefresh = (ofId: string) => {
    const existingTimer = syncListenersTimers.get(ofId);
    if (existingTimer) clearTimeout(existingTimer);
    const nextTimer = setTimeout(() => {
      syncListenersTimers.delete(ofId);
      void pullOficinaFromCloud(ofId, true, singleShopPurge);
    }, 350);
    syncListenersTimers.set(ofId, nextTimer);
  };

  for (const ofId of uniqueIds) {
    let skipFirstOf = true;
    activeListeners.push(
      onSnapshot(
        doc(db, 'oficinas', ofId),
        () => {
          if (skipFirstOf) {
            skipFirstOf = false;
            return;
          }
          if (!applyingRemoteSync) debounceRefresh(ofId);
        },
        (error) => handleFirestoreError(error, OperationType.GET, `oficinas/${ofId}`)
      )
    );

    const subCollections = ['clientes', 'veiculos', 'ordens_servico', 'usuarios_loja'] as const;
    for (const sub of subCollections) {
      let skipFirst = true;
      const path = `oficinas/${ofId}/${sub}`;
      const q = query(collection(db, 'oficinas', ofId, sub), limit(500));
      activeListeners.push(
        onSnapshot(
          q,
          () => {
            if (skipFirst) {
              skipFirst = false;
              return;
            }
            if (!applyingRemoteSync) debounceRefresh(ofId);
          },
          (error) => handleFirestoreError(error, OperationType.LIST, path)
        )
      );
    }
  }
}

// =========================================================================
// Fluxo Completo de Entrada Google + Descoberta Multi-Máquina
// =========================================================================
export interface CloudSyncBootstrapResult {
  isMaster: boolean;
  oficinaIds: string[];
  resolvedOficinaId: string | null;
  perfilLocal: 'SUPERADMIN' | 'ADMINISTRADOR' | 'MECANICO';
  email: string;
  nome: string;
  erroAcesso?: string;
}

export async function bootstrapCloudSyncAfterLogin(
  oficinaHintId?: string | null,
  urlSlugHint?: string | null
): Promise<CloudSyncBootstrapResult> {
  const info = getCloudUserInfo();
  if (!info) {
    throw new Error('Sessão Google não encontrada.');
  }
  if (!info.emailVerified || !info.email) {
    throw new Error('Sua conta precisa ter um e-mail verificado para sincronização em nuvem.');
  }

  // 1. Garante perfil /users/{uid} e /admins/{uid} se Master
  if (info.isMaster) {
    await upsertDoc(
      doc(db, 'admins', info.uid),
      { uid: info.uid, email: info.email, nome: info.displayName },
      { email: info.email, nome: info.displayName },
      `admins/${info.uid}`
    );
  }

  // 2. Descobre lojas vinculadas ao usuário
  let targetOficinaId: string | null = oficinaHintId ? sanitizeDocId(oficinaHintId) : null;
  let perfilFinal: 'SUPERADMIN' | 'ADMINISTRADOR' | 'MECANICO' = info.isMaster
    ? 'SUPERADMIN'
    : 'ADMINISTRADOR';
  const syncedOficinaIds: string[] = [];

  if (info.isMaster) {
    await upsertDoc(
      doc(db, 'users', info.uid),
      {
        uid: info.uid,
        email: info.email,
        nome: info.displayName,
        role: 'SUPERADMIN',
        oficinaId: targetOficinaId || 'oficina_matriz',
      },
      {
        email: info.email,
        nome: info.displayName,
        role: 'SUPERADMIN',
        oficinaId: targetOficinaId || 'oficina_matriz',
      },
      `users/${info.uid}`
    );

    let cloudOficinas: OficinaConfig[] = [];
    try {
      const snap = await getDocs(query(collection(db, 'oficinas'), limit(100)));
      cloudOficinas = snap.docs.map((d) => d.data() as OficinaConfig);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'oficinas');
    }

    if (cloudOficinas.length > 0) {
      for (const ofItem of cloudOficinas) {
        await pullOficinaFromCloud(ofItem.id);
        syncedOficinaIds.push(ofItem.id);
      }
      targetOficinaId = targetOficinaId || cloudOficinas[0].id;
    }

    // Também sobe oficinas locais que ainda não existam na nuvem (primeira máquina)
    const localOficinas = await executeQuery<OficinaConfig>('SELECT * FROM oficina');
    const cloudIds = new Set(cloudOficinas.map((o) => sanitizeDocId(o.id)));
    for (const loc of localOficinas) {
      const locId = sanitizeDocId(loc.id);
      if (!cloudIds.has(locId)) {
        await pushLocalOficinaBundleToCloud(loc);
        syncedOficinaIds.push(locId);
      }
    }

    startRealtimeCloudSync(syncedOficinaIds);
    return {
      isMaster: true,
      oficinaIds: syncedOficinaIds,
      resolvedOficinaId: targetOficinaId || localOficinas[0]?.id || 'oficina_matriz',
      perfilLocal: 'SUPERADMIN',
      email: info.email,
      nome: info.displayName,
    };
  }

  // Usuário Lojista (ADMINISTRADOR ou MECANICO)
  let userDocSnap;
  try {
    userDocSnap = await getDoc(doc(db, 'users', info.uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${info.uid}`);
  }

  const userProfileOficinaId = userDocSnap?.exists()
    ? String(userDocSnap.data().oficinaId || '')
    : '';

  // Consulta vínculos/convites nominais por e-mail
  let linkOficinaId = '';
  let linkSlug = '';
  try {
    const linksSnap = await getDocs(
      query(collection(db, 'user_oficina_links'), where('email', '==', info.email), limit(10))
    );
    const activeLink = linksSnap.docs.find((d) => d.data().ativo === true)?.data();
    if (activeLink) {
      linkOficinaId = String(activeLink.oficinaId || '');
      linkSlug = String(activeLink.slug || '').trim().toLowerCase();
      if (targetOficinaId && linkOficinaId && targetOficinaId !== linkOficinaId) {
        return {
          isMaster: false,
          oficinaIds: [],
          resolvedOficinaId: null,
          perfilLocal: 'MECANICO',
          email: info.email,
          nome: info.displayName,
          erroAcesso: `A conta Google "${info.email}" pertence a outra oficina e não está autorizada nesta loja.`,
        };
      }
      if (urlSlugHint && linkSlug && linkSlug !== urlSlugHint.trim().toLowerCase()) {
        return {
          isMaster: false,
          oficinaIds: [],
          resolvedOficinaId: null,
          perfilLocal: 'MECANICO',
          email: info.email,
          nome: info.displayName,
          erroAcesso: `Acesso negado: a conta "${info.email}" pertence a outra oficina e não está vinculada ao endereço /loja/${urlSlugHint}.`,
        };
      }
      targetOficinaId = targetOficinaId || linkOficinaId;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'user_oficina_links');
  }

  targetOficinaId = targetOficinaId || userProfileOficinaId || null;

  // Se o link da URL apontou uma loja, verifica se já é membro ou possui convite pendente para reivindicar atomicamente
  if (targetOficinaId) {
    const membroRef = doc(db, 'oficinas', targetOficinaId, 'membros', info.uid);
    let membroSnap;
    try {
      membroSnap = await getDoc(membroRef);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.GET,
        `oficinas/${targetOficinaId}/membros/${info.uid}`
      );
    }

    if (membroSnap.exists()) {
      const mData = membroSnap.data();
      if (!mData.ativo) {
        return {
          isMaster: false,
          oficinaIds: [],
          resolvedOficinaId: null,
          perfilLocal: 'MECANICO',
          email: info.email,
          nome: info.displayName,
          erroAcesso: 'Seu acesso nesta oficina foi desativado pelo administrador.',
        };
      }
      perfilFinal = mData.perfil === 'MECANICO' ? 'MECANICO' : 'ADMINISTRADOR';
    } else {
      // Tenta localizar convite nominal pendente nessa oficina
      let conviteClaimed = false;
      try {
        const convSnap = await getDocs(
          query(
            collection(db, 'oficinas', targetOficinaId, 'convites'),
            where('email', '==', info.email),
            limit(5)
          )
        );
        const convDoc = convSnap.docs.find(
          (d) => d.data().ativo === true && d.data().claimedByUid === ''
        );
        if (convDoc) {
          const convData = convDoc.data();
          perfilFinal = convData.perfil === 'MECANICO' ? 'MECANICO' : 'ADMINISTRADOR';
          const batch = writeBatch(db);
          batch.set(membroRef, {
            uid: info.uid,
            oficinaId: targetOficinaId,
            email: info.email,
            nome: convData.nome || info.displayName,
            perfil: perfilFinal,
            ativo: true,
            conviteId: convDoc.id,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.update(convDoc.ref, {
            claimedByUid: info.uid,
            updatedAt: serverTimestamp(),
          });
          await batch.commit();
          conviteClaimed = true;
        }
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.WRITE,
          `oficinas/${targetOficinaId}/convites`
        );
      }

      if (!conviteClaimed) {
        // Verifica se a loja ainda não existe na nuvem e existe localmente (bootstrap inicial do dono da loja)
        const localTarget = await executeQuery<OficinaConfig>(
          'SELECT * FROM oficina WHERE id = $1',
          [targetOficinaId]
        );
        if (localTarget.length > 0) {
          try {
            await pushLocalOficinaBundleToCloud(localTarget[0]);
            perfilFinal = 'ADMINISTRADOR';
          } catch {
            return {
              isMaster: false,
              oficinaIds: [],
              resolvedOficinaId: null,
              perfilLocal: 'MECANICO',
              email: info.email,
              nome: info.displayName,
              erroAcesso: `A conta Google "${info.email}" não possui convite ativo para esta loja.`,
            };
          }
        } else {
          return {
            isMaster: false,
            oficinaIds: [],
            resolvedOficinaId: null,
            perfilLocal: 'MECANICO',
            email: info.email,
            nome: info.displayName,
            erroAcesso: `A conta Google "${info.email}" não está vinculada a esta oficina. Solicite um convite ao administrador.`,
          };
        }
      }
    }
  } else {
    // Primeiro acesso sem hint de URL e sem convite: sobe oficina local existente caso exista e ainda não tenha dono na nuvem
    const localOficinas = await executeQuery<OficinaConfig>('SELECT * FROM oficina LIMIT 1');
    if (localOficinas.length > 0) {
      targetOficinaId = sanitizeDocId(localOficinas[0].id);
      await pushLocalOficinaBundleToCloud(localOficinas[0]);
      perfilFinal = 'ADMINISTRADOR';
    } else {
      return {
        isMaster: false,
        oficinaIds: [],
        resolvedOficinaId: null,
        perfilLocal: 'MECANICO',
        email: info.email,
        nome: info.displayName,
        erroAcesso: `Nenhuma oficina encontrada para o e-mail "${info.email}". Abra pelo link exclusivo da sua loja ou solicite ao Administrador Geral.`,
      };
    }
  }

  await upsertDoc(
    doc(db, 'users', info.uid),
    {
      uid: info.uid,
      email: info.email,
      nome: info.displayName,
      role: 'USER',
      oficinaId: targetOficinaId,
    },
    {
      email: info.email,
      nome: info.displayName,
      oficinaId: targetOficinaId,
    },
    `users/${info.uid}`
  );

  // Baixa os dados mais recentes da loja da nuvem para o PGlite local e ativa listener em tempo real
  const pulled = await pullOficinaFromCloud(targetOficinaId, true, true);
  if (pulled && urlSlugHint && pulled.slug && pulled.slug.toLowerCase() !== urlSlugHint.trim().toLowerCase()) {
    return {
      isMaster: false,
      oficinaIds: [],
      resolvedOficinaId: null,
      perfilLocal: 'MECANICO',
      email: info.email,
      nome: info.displayName,
      erroAcesso: `Acesso negado: esta conta está vinculada à loja "${pulled.nome}" (/loja/${pulled.slug}) e não ao endereço /loja/${urlSlugHint}.`,
    };
  }
  if (!pulled) {
    const localOficinas = await executeQuery<OficinaConfig>(
      'SELECT * FROM oficina WHERE id = $1',
      [targetOficinaId]
    );
    if (localOficinas.length > 0) {
      await pushLocalOficinaBundleToCloud(localOficinas[0]);
    }
  }

  syncedOficinaIds.push(targetOficinaId);
  startRealtimeCloudSync(syncedOficinaIds, true);

  return {
    isMaster: false,
    oficinaIds: syncedOficinaIds,
    resolvedOficinaId: targetOficinaId,
    perfilLocal: perfilFinal,
    email: info.email,
    nome: info.displayName,
  };
}

export async function syncAllLocalStoresToCloud(targetOficinaId?: string): Promise<number> {
  if (!isCloudSyncActive()) {
    throw new Error('Entre com sua conta Google antes de sincronizar com a nuvem.');
  }
  const oficinas = targetOficinaId
    ? await executeQuery<OficinaConfig>('SELECT * FROM oficina WHERE id = $1', [targetOficinaId])
    : await executeQuery<OficinaConfig>('SELECT * FROM oficina');

  for (const ofItem of oficinas) {
    await pushLocalOficinaBundleToCloud(ofItem);
  }
  dispatchCloudUpdatedEvent(targetOficinaId);
  return oficinas.length;
}
