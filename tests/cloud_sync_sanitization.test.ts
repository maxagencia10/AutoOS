import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  isMasterCloudEmail,
  sanitizeDocId,
  sanitizeImageForCloud,
  buildOficinaCloudPayload,
  buildUsuarioLojaCloudPayload,
  buildClienteCloudPayload,
  buildVeiculoCloudPayload,
  buildOrdemServicoCloudPayload,
  buildItemOSCloudPayload,
  buildHistoricoCloudPayload,
  isCloudSyncActive,
} from '../src/services/firestoreSyncService';
import { OficinaConfig, Usuario, Cliente, Veiculo, OrdemServico } from '../src/types';

let passou = 0;
let falhou = 0;

function testar(nome: string, fn: () => void) {
  try {
    fn();
    console.log(`✅ PASSOU: ${nome}`);
    passou++;
  } catch (err: any) {
    console.error(`❌ FALHOU: ${nome} -> ${err.message}`);
    falhou++;
  }
}

testar('Node test environment keeps isCloudSyncActive() false without browser Firebase session', () => {
  assert.equal(isCloudSyncActive(), false);
});

testar('isMasterCloudEmail reconhece apenas e-mails autorizados (case-insensitive)', () => {
  assert.equal(isMasterCloudEmail('maxagencia10@gmail.com'), true);
  assert.equal(isMasterCloudEmail('MAXAGENCIA@GMAIL.COM'), true);
  assert.equal(isMasterCloudEmail('lojista@oficina.com'), false);
  assert.equal(isMasterCloudEmail(null), false);
});

testar('sanitizeDocId remove caracteres proibidos e limita a 128 caracteres', () => {
  assert.equal(sanitizeDocId('../admin/teste?123'), '___admin_teste_123');
  assert.equal(sanitizeDocId('a'.repeat(200)).length, 128);
  assert.match(sanitizeDocId('oficina_matriz-01'), /^[a-zA-Z0-9_\-]+$/);
});

testar('sanitizeImageForCloud preserva imagens válidas e omite base64 acima do limite seguro', () => {
  const small = 'data:image/png;base64,abc123';
  assert.equal(sanitizeImageForCloud(small), small);
  const huge = 'data:image/png;base64,' + 'A'.repeat(160000);
  assert.equal(sanitizeImageForCloud(huge), '');
});

testar('buildOficinaCloudPayload gera estrutura estrita compatível com firestore.rules', () => {
  const oficina: OficinaConfig = {
    id: 'oficina_teste',
    nome: 'Oficina Teste',
    razao_social: 'Oficina Teste Ltda',
    nome_fantasia: 'Oficina Teste',
    cnpj: '12.345.678/0001-90',
    telefone: '1133334444',
    whatsapp: '11999998888',
    email: 'contato@teste.com',
    cep: '01310-100',
    logradouro: 'Av Paulista',
    numero: '100',
    complemento: '',
    bairro: 'Bela Vista',
    cidade: 'São Paulo',
    estado: 'SP',
    logo: 'data:image/png;base64,' + 'B'.repeat(170000),
    texto_padrao_garantia: '90 dias',
    slug: 'oficina-teste',
    status_empresa: 'ATIVA',
    plano: 'PRO',
    limite_os_mensal: 500.8 as any,
  };
  const payload = buildOficinaCloudPayload(oficina, 'uid_123');
  assert.equal(payload.id, 'oficina_teste');
  assert.equal(payload.ownerUid, 'uid_123');
  assert.equal(payload.logo, '');
  assert.equal(Number.isInteger(payload.limite_os_mensal), true);
  assert.equal(payload.limite_os_mensal, 501);
});

testar('buildUsuarioLojaCloudPayload nunca expõe senha nem perfil SUPERADMIN', () => {
  const user: Usuario = {
    id: 'usr_1',
    oficina_id: 'oficina_1',
    nome: 'João Mecânico',
    email: 'JOAO@OFICINA.COM',
    senha: 'segredo-nao-deve-ir',
    perfil: 'SUPERADMIN',
    ativo: true,
  };
  const payload = buildUsuarioLojaCloudPayload(user, 'oficina_1');
  assert.equal('senha' in payload, false);
  assert.equal(payload.perfil, 'MECANICO');
  assert.equal(payload.email, 'joao@oficina.com');
});

testar('Builders de Cliente, Veiculo, OS, ItemOS e Historico respeitam tipos e bounds', () => {
  const cli: Cliente = {
    id: 'cli_1',
    oficina_id: 'oficina_1',
    nome: 'Maria',
    cpf_cnpj: '123',
    telefone: '',
    whatsapp: '',
    email: '',
    cep: '',
    logradouro: '',
    numero: '',
    complemento: '',
    bairro: '',
    cidade: '',
    estado: '',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
  const cliP = buildClienteCloudPayload(cli, 'oficina_1');
  assert.equal(cliP.oficina_id, 'oficina_1');

  const veic: Veiculo = {
    id: 'veic_1',
    cliente_id: 'cli_1',
    veiculo: 'Civic',
    marca: 'Honda',
    ano: 2022,
    cor: 'Preto',
    placa: 'ABC1D23',
    quilometragem: 50000.4 as any,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
  const veicP = buildVeiculoCloudPayload(veic, 'oficina_1');
  assert.equal(veicP.quilometragem, 50000);

  const os: OrdemServico = {
    id: 'os_1',
    oficina_id: 'oficina_1',
    numero: 10,
    numero_formatado: 'OS Nº 000010',
    data: '2026-01-01',
    hora: '10:00',
    cliente_id: 'cli_1',
    veiculo_id: 'veic_1',
    cliente_nome: 'Maria',
    cliente_cpf_cnpj: '',
    cliente_telefone: '',
    cliente_whatsapp: '',
    cliente_email: '',
    cliente_endereco: '',
    cliente_cep: '',
    veiculo_modelo: 'Civic',
    veiculo_marca: 'Honda',
    veiculo_ano: 2022,
    veiculo_cor: 'Preto',
    veiculo_placa: 'ABC1D23',
    quilometragem: 50000,
    reclamacao_cliente: 'Revisão',
    diagnostico_avaliacao: '',
    itens: [
      {
        id: 'it_1',
        tipo: 'SERVICO',
        descricao: 'Troca de óleo',
        quantidade: 1,
        valor_unitario: 250,
        valor_total: 250,
      },
    ],
    subtotal: 250,
    desconto: 0,
    acrescimo: 0,
    total: 250,
    forma_pagamento: 'Pix',
    observacoes: '',
    garantia: '90 dias',
    status: 'ABERTA',
    usuario_responsavel_id: 'usr_1',
    usuario_responsavel_nome: 'João',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
  const osP = buildOrdemServicoCloudPayload(os, 'oficina_1');
  assert.equal(osP.numero, 10);
  assert.equal(osP.itens.length, 1);

  const itP = buildItemOSCloudPayload(os.itens[0], 'os_1');
  assert.equal(itP.os_id, 'os_1');

  const histP = buildHistoricoCloudPayload(
    {
      id: 'h_1',
      os_id: 'os_1',
      status_anterior: 'INÍCIO',
      status_novo: 'ABERTA',
      usuario_id: 'usr_1',
      usuario_nome: 'João',
      motivo: 'Abertura',
      data_hora: '2026-01-01T10:00:00Z',
    },
    'os_1'
  );
  assert.equal(histP.os_id, 'os_1');
});

testar('NovaOrdemServicoModal delega numeração atômica ao repositório em novas OS', () => {
  const modalSource = fs.readFileSync('src/components/NovaOrdemServicoModal.tsx', 'utf8');
  assert.equal(
    modalSource.includes('numero: osParaEditar ? numeroSequencial : 0'),
    true,
    'NovaOrdemServicoModal deve enviar numero: 0 em novas OS para alocação atômica multi-máquina'
  );
});

testar('AuthContext realiza retomada automática em nuvem e não exibe erro falso de cold-start', () => {
  const authSource = fs.readFileSync('src/context/AuthContext.tsx', 'utf8');
  assert.equal(
    authSource.includes('bootstrapCloudSyncAfterLogin(oficinaHintId, resolvidoUrl.urlSlug)'),
    true,
    'AuthContext deve validar slug da URL durante bootstrap em nuvem'
  );
  assert.equal(
    authSource.includes("setErroPortalLoja('Loja não encontrada para este link exclusivo.')"),
    false,
    'AuthContext não deve emitir erro prematuro antes da sincronização em nuvem em dispositivos vazios'
  );
});

testar('AuthContext e telas Master suportam autenticação em nuvem via E-mail/Senha exigindo emailVerified', () => {
  const authSource = fs.readFileSync('src/context/AuthContext.tsx', 'utf8');
  const modalSource = fs.readFileSync('src/components/AdminLoginModal.tsx', 'utf8');
  const loginSource = fs.readFileSync('src/components/LoginView.tsx', 'utf8');

  assert.equal(authSource.includes('signInWithEmailPasswordCloud(emailParaNuvem, senhaLimpa)'), true);
  assert.equal(authSource.includes('if (!fbUser.emailVerified)'), true);
  assert.equal(authSource.includes('if (!isMasterCloudEmail(fbEmailLower))'), true);
  assert.equal(authSource.includes('erroEnvioVerificacao = translateFirebaseAuthError(sendErr)'), true);
  assert.equal(authSource.includes('linkPasswordToCurrentCloudUser(emailLower, senhaParaVincular)'), true);
  assert.equal(modalSource.includes('loginAdminGeral(identificador, senha, tentarNuvem)'), true);
  assert.equal(modalSource.includes('reenviarVerificacaoNuvem(identificador, senha)'), true);
  assert.equal(loginSource.includes('loginAdminGeral(idUsar, senha, tentarNuvem)'), true);
  assert.equal(loginSource.includes('reenviarVerificacaoNuvem(identificador, senha)'), true);
});

console.log(`\nResumo Cloud Sync Payload Tests: ${passou} PASSOU | ${falhou} FALHOU`);
if (falhou > 0) {
  process.exit(1);
}
