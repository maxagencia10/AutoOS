import { PGlite } from '@electric-sql/pglite';
import {
  OFICINA_PADRAO,
  USUARIOS_INICIAIS,
  CLIENTES_DEMO,
  VEICULOS_DEMO,
  ORDENS_SERVICO_DEMO,
} from './initialData';
import { BackupMetadata } from '../types';
import { verifyAndRecoverPostmasterPid } from './postmasterManager';
export { verifyAndRecoverPostmasterPid };

let pgInstance: PGlite | null = null;
let isInitialized = false;
let initPromise: Promise<PGlite> | null = null;

/**
 * Mutex Assíncrono com encadeamento de fila FIFO resiliente.
 * Garante que operações e transações no PGlite (WASM) sejam rigorosamente serializadas,
 * prevenindo colisões no protocolo interno e corrupção de concorrência.
 */
class AsyncMutex {
  private queue: Promise<void> = Promise.resolve();

  async runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    let release: () => void;
    const waitPromise = new Promise<void>((resolve) => {
      release = resolve;
    });
    const currentQueue = this.queue;
    this.queue = currentQueue.then(() => waitPromise, () => waitPromise);

    await currentQueue;
    try {
      return await fn();
    } finally {
      release!();
    }
  }
}

export const dbMutex = new AsyncMutex();

export interface TransactionClient {
  query<T = any>(sql: string, params?: any[]): Promise<T[]>;
  command(sql: string, params?: any[]): Promise<void>;
  exec(sql: string): Promise<void>;
}

// SQL DDL para criação do schema PostgreSQL
const SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS migrations (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL UNIQUE,
    applied_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS oficina (
    id VARCHAR(50) PRIMARY KEY,
    nome VARCHAR(255) NOT NULL,
    razao_social VARCHAR(255),
    nome_fantasia VARCHAR(255),
    cnpj VARCHAR(30),
    telefone VARCHAR(30),
    whatsapp VARCHAR(30),
    email VARCHAR(150),
    cep VARCHAR(10),
    logradouro VARCHAR(255),
    numero VARCHAR(30),
    complemento VARCHAR(100),
    bairro VARCHAR(100),
    cidade VARCHAR(100),
    estado VARCHAR(2),
    logo TEXT,
    banner_cabecalho TEXT,
    cabecalho_fundo TEXT,
    cabecalho_logo TEXT,
    cabecalho_escritas TEXT,
    modo_cabecalho VARCHAR(30) DEFAULT 'composto',
    texto_institucional TEXT,
    texto_padrao_garantia TEXT,
    texto_padrao_condicoes TEXT,
    status_empresa VARCHAR(30) DEFAULT 'ATIVA',
    plano VARCHAR(30) DEFAULT 'PRO',
    limite_os_mensal INTEGER DEFAULT 500,
    data_expiracao VARCHAR(30),
    responsavel_nome VARCHAR(150),
    responsavel_contato VARCHAR(100),
    slug VARCHAR(120) UNIQUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS usuarios (
    id VARCHAR(50) PRIMARY KEY,
    oficina_id VARCHAR(50),
    nome VARCHAR(150) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    senha VARCHAR(255) NOT NULL,
    telefone VARCHAR(30),
    cep VARCHAR(10),
    logradouro VARCHAR(255),
    numero VARCHAR(30),
    bairro VARCHAR(100),
    cidade VARCHAR(100),
    estado VARCHAR(2),
    perfil VARCHAR(30) NOT NULL,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS clientes (
    id VARCHAR(50) PRIMARY KEY,
    oficina_id VARCHAR(50),
    nome VARCHAR(255) NOT NULL,
    cpf_cnpj VARCHAR(30),
    telefone VARCHAR(30),
    whatsapp VARCHAR(30),
    email VARCHAR(150),
    cep VARCHAR(10),
    logradouro VARCHAR(255),
    numero VARCHAR(30),
    complemento VARCHAR(100),
    bairro VARCHAR(100),
    cidade VARCHAR(100),
    estado VARCHAR(2),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS veiculos (
    id VARCHAR(50) PRIMARY KEY,
    cliente_id VARCHAR(50) NOT NULL,
    veiculo VARCHAR(100) NOT NULL,
    marca VARCHAR(60) NOT NULL,
    ano INTEGER NOT NULL,
    cor VARCHAR(40) NOT NULL,
    placa VARCHAR(15) NOT NULL,
    quilometragem INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ordens_servico (
    id VARCHAR(50) PRIMARY KEY,
    oficina_id VARCHAR(50) DEFAULT 'oficina_matriz',
    numero INTEGER NOT NULL UNIQUE,
    numero_formatado VARCHAR(20) NOT NULL,
    data VARCHAR(10) NOT NULL,
    hora VARCHAR(8) NOT NULL,
    cliente_id VARCHAR(50) NOT NULL,
    veiculo_id VARCHAR(50) NOT NULL,
    cliente_nome VARCHAR(255) NOT NULL,
    cliente_cpf_cnpj VARCHAR(30),
    cliente_telefone VARCHAR(30),
    cliente_whatsapp VARCHAR(30),
    cliente_email VARCHAR(150),
    cliente_endereco VARCHAR(300),
    cliente_cep VARCHAR(10),
    veiculo_modelo VARCHAR(100) NOT NULL,
    veiculo_marca VARCHAR(60) NOT NULL,
    veiculo_ano INTEGER NOT NULL,
    veiculo_cor VARCHAR(40) NOT NULL,
    veiculo_placa VARCHAR(15) NOT NULL,
    quilometragem INTEGER NOT NULL DEFAULT 0,
    quilometragem_anterior INTEGER DEFAULT 0,
    reclamacao_cliente TEXT NOT NULL,
    diagnostico_avaliacao TEXT,
    subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    desconto NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    acrescimo NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    forma_pagamento VARCHAR(30) NOT NULL DEFAULT 'Pix',
    observacoes TEXT,
    garantia TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'ABERTA',
    motivo_cancelamento TEXT,
    cancelado_por_usuario VARCHAR(150),
    data_cancelamento VARCHAR(30),
    usuario_responsavel_id VARCHAR(50),
    usuario_responsavel_nome VARCHAR(150) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS itens_os (
    id VARCHAR(50) PRIMARY KEY,
    os_id VARCHAR(50) NOT NULL,
    tipo VARCHAR(20) NOT NULL DEFAULT 'SERVICO',
    descricao VARCHAR(255) NOT NULL,
    quantidade NUMERIC(10, 2) NOT NULL DEFAULT 1.00,
    valor_unitario NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    valor_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00
);

CREATE TABLE IF NOT EXISTS historico_status (
    id VARCHAR(50) PRIMARY KEY,
    os_id VARCHAR(50) NOT NULL,
    status_anterior VARCHAR(30) NOT NULL,
    status_novo VARCHAR(30) NOT NULL,
    usuario_id VARCHAR(50),
    usuario_nome VARCHAR(150) NOT NULL,
    motivo TEXT,
    data_hora TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS atualizacoes_sistema (
    id VARCHAR(50) PRIMARY KEY,
    versao_anterior VARCHAR(50) NOT NULL,
    versao_instalada VARCHAR(50) NOT NULL,
    tipo_origem VARCHAR(50) NOT NULL,
    local_origem TEXT NOT NULL,
    descricao TEXT,
    data_hora TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    usuario_nome VARCHAR(150),
    status VARCHAR(30) NOT NULL DEFAULT 'SUCESSO',
    backup_snapshot TEXT
);

CREATE TABLE IF NOT EXISTS sistema_info (
    chave VARCHAR(50) PRIMARY KEY,
    valor TEXT NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
`;

// Hook para testes unitários de resiliência e injeção controlada de falhas no cold-start
export let _initFailureInjectorForTesting: (() => Promise<void> | void) | null = null;
export function _setInitFailureInjectorForTesting(
  fn: (() => Promise<void> | void) | null
): void {
  _initFailureInjectorForTesting = fn;
}

export async function getPgEngine(): Promise<PGlite> {
  if (pgInstance && isInitialized && !pgInstance.closed) {
    return pgInstance;
  }
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    try {
      if (_initFailureInjectorForTesting) {
        await _initFailureInjectorForTesting();
      }

      if (!pgInstance || pgInstance.closed) {
        if (typeof window !== 'undefined' && 'indexedDB' in window) {
          try {
            pgInstance = new PGlite('idb://oficina_mecanica_pg_v1');
            await pgInstance.waitReady;
          } catch (idbErr: any) {
            const allowFallback = typeof process !== 'undefined' && process.env?.ALLOW_MEMORY_FALLBACK === 'true';
            if (allowFallback) {
              console.warn('[AutoOS] ALLOW_MEMORY_FALLBACK ativo: inicializando em memória após falha do IndexedDB:', idbErr);
              pgInstance = new PGlite();
              await pgInstance.waitReady;
            } else {
              console.error('[AutoOS] Falha crítica de persistência ao inicializar IndexedDB:', idbErr);
              throw new Error(
                `[AutoOS] Falha crítica de persistência: Não foi possível inicializar o banco IndexedDB ('idb://oficina_mecanica_pg_v1'). ` +
                `Fallback em memória rejeitado para prevenir perda de dados. Detalhes: ${idbErr?.message || String(idbErr)}`
              );
            }
          }
        } else {
          // Ambiente Node / Servidor / Testes
          const customDataDir = process.env.AUTOOS_DATA_DIR;
          if (customDataDir) {
            await verifyAndRecoverPostmasterPid(customDataDir);
            pgInstance = new PGlite(customDataDir);
          } else {
            pgInstance = new PGlite();
          }
          await pgInstance.waitReady;
        }
      }

      if (!isInitialized) {
        await initializeDatabase(pgInstance);
        isInitialized = true;
      }

      return pgInstance;
    } catch (err) {
      console.error('[AutoOS] Falha crítica na inicialização do PGlite:', err);
      // Limpeza de estado para permitir recuperação limpa em novas chamadas
      pgInstance = null;
      isInitialized = false;
      initPromise = null;
      throw err;
    }
  })();

  return initPromise;
}

/**
 * Encerramento limpo e gracioso do engine PGlite.
 * Aguarda operações pendentes na fila, fecha o banco e libera recursos.
 */
export async function closePgEngine(): Promise<void> {
  await dbMutex.runExclusive(async () => {
    if (initPromise) {
      try {
        await initPromise;
      } catch {
        // Ignora erro da inicialização anterior para permitir fechamento limpo
      }
    }
    if (pgInstance) {
      try {
        if (!pgInstance.closed) {
          await pgInstance.close();
        }
      } catch (err) {
        console.warn('[AutoOS] Aviso ao encerrar PGlite:', err);
      }
      pgInstance = null;
      isInitialized = false;
      initPromise = null;
    }
  });
}

async function initializeDatabase(db: PGlite): Promise<void> {
  // 1. Executa criação das tabelas
  await db.exec(SCHEMA_DDL);

  // Garante que as novas colunas de cabeçalho, Micro-SaaS multi-tenant e dados de usuários existam
  const migrations = [
    'ALTER TABLE oficina ADD COLUMN IF NOT EXISTS banner_cabecalho TEXT',
    'ALTER TABLE oficina ADD COLUMN IF NOT EXISTS cabecalho_fundo TEXT',
    'ALTER TABLE oficina ADD COLUMN IF NOT EXISTS cabecalho_logo TEXT',
    'ALTER TABLE oficina ADD COLUMN IF NOT EXISTS cabecalho_escritas TEXT',
    "ALTER TABLE oficina ADD COLUMN IF NOT EXISTS modo_cabecalho VARCHAR(30) DEFAULT 'composto'",
    "ALTER TABLE oficina ADD COLUMN IF NOT EXISTS status_empresa VARCHAR(30) DEFAULT 'ATIVA'",
    "ALTER TABLE oficina ADD COLUMN IF NOT EXISTS plano VARCHAR(30) DEFAULT 'PRO'",
    'ALTER TABLE oficina ADD COLUMN IF NOT EXISTS limite_os_mensal INTEGER DEFAULT 500',
    'ALTER TABLE oficina ADD COLUMN IF NOT EXISTS data_expiracao VARCHAR(30)',
    'ALTER TABLE oficina ADD COLUMN IF NOT EXISTS responsavel_nome VARCHAR(150)',
    'ALTER TABLE oficina ADD COLUMN IF NOT EXISTS responsavel_contato VARCHAR(100)',
    "ALTER TABLE ordens_servico ADD COLUMN IF NOT EXISTS oficina_id VARCHAR(50) DEFAULT 'oficina_matriz'",
    "ALTER TABLE clientes ADD COLUMN IF NOT EXISTS oficina_id VARCHAR(50) DEFAULT 'oficina_matriz'",
    "ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS oficina_id VARCHAR(50) DEFAULT 'oficina_matriz'",
    'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS telefone VARCHAR(30)',
    'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS cep VARCHAR(10)',
    'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS logradouro VARCHAR(255)',
    'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS numero VARCHAR(30)',
    'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS bairro VARCHAR(100)',
    'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS cidade VARCHAR(100)',
    'ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS estado VARCHAR(2)',
    "ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS senha VARCHAR(255) DEFAULT '123'",
    'ALTER TABLE oficina ADD COLUMN IF NOT EXISTS slug VARCHAR(120)',
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_oficina_slug ON oficina(slug)',
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_ordens_servico_numero ON ordens_servico(numero)',
  ];

  for (const sql of migrations) {
    try {
      await db.exec(sql);
    } catch {
      // Ignora caso a coluna já exista
    }
  }

  // Garante que todas as oficinas existentes possuam slug único exclusivo
  try {
    const semSlug = await db.query<{ id: string; nome: string }>(
      "SELECT id, nome FROM oficina WHERE slug IS NULL OR TRIM(slug) = ''"
    );
    for (const row of semSlug.rows) {
      const base = (row.nome || 'loja')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'loja';
      const sufixo = (row.id || 'matriz').replace(/^oficina_/, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(-6) || '01';
      const slugGerado = `${base}-${sufixo}`;
      await db.query('UPDATE oficina SET slug = $1 WHERE id = $2', [slugGerado, row.id]);
    }
  } catch {
    // Backfill silencioso
  }

  // 2. Registra migration inicial
  const migrationCheck = await db.query<{ count: string }>(
    `SELECT count(*) as count FROM migrations WHERE name = '001_initial_schema'`
  );
  if (parseInt(migrationCheck.rows[0]?.count || '0', 10) === 0) {
    await db.query(
      `INSERT INTO migrations (name) VALUES ('001_initial_schema')`
    );
  }

  // 3. Em uma nova instalação, garante que a oficina padrão e o usuário Super Administrador Geral existam no banco
  const oficinaCheck = await db.query<{ count: string }>('SELECT count(*) as count FROM oficina');
  if (parseInt(oficinaCheck.rows[0]?.count || '0', 10) === 0) {
    await db.query(
      `INSERT INTO oficina (
        id, nome, razao_social, nome_fantasia, cnpj, telefone, whatsapp, email,
        cep, logradouro, numero, complemento, bairro, cidade, estado,
        modo_cabecalho, status_empresa, plano, limite_os_mensal,
        texto_institucional, texto_padrao_garantia, texto_padrao_condicoes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)`,
      [
        OFICINA_PADRAO.id,
        OFICINA_PADRAO.nome,
        OFICINA_PADRAO.razao_social,
        OFICINA_PADRAO.nome_fantasia,
        OFICINA_PADRAO.cnpj,
        OFICINA_PADRAO.telefone,
        OFICINA_PADRAO.whatsapp,
        OFICINA_PADRAO.email,
        OFICINA_PADRAO.cep,
        OFICINA_PADRAO.logradouro,
        OFICINA_PADRAO.numero,
        OFICINA_PADRAO.complemento,
        OFICINA_PADRAO.bairro,
        OFICINA_PADRAO.cidade,
        OFICINA_PADRAO.estado,
        'composto',
        'ATIVA',
        'PRO',
        1000,
        OFICINA_PADRAO.texto_institucional,
        OFICINA_PADRAO.texto_padrao_garantia,
        OFICINA_PADRAO.texto_padrao_condicoes,
      ]
    );
  }

  const usuarioCheck = await db.query<{ count: string }>('SELECT count(*) as count FROM usuarios');
  if (parseInt(usuarioCheck.rows[0]?.count || '0', 10) === 0) {
    await db.query(
      `INSERT INTO usuarios (id, oficina_id, nome, email, senha, perfil, ativo, telefone)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        'admin_master',
        OFICINA_PADRAO.id,
        'Administrador Geral (Master)',
        'maxagencia@gmail.com',
        'admin137713',
        'SUPERADMIN',
        true,
        '(11) 96944-0424',
      ]
    );
  }

  // 3.1. Migração única e idempotente para atualizar o usuário master legado para maxagencia@gmail.com
  // Executa apenas uma vez por banco (registrada em `migrations`), preservando futuras alterações feitas pelo painel.
  try {
    const migMasterCheck = await db.query<{ count: string }>(
      `SELECT count(*) as count FROM migrations WHERE name = '002_update_master_superadmin_maxagencia'`
    );
    if (parseInt(migMasterCheck.rows[0]?.count || '0', 10) === 0) {
      const conflito = await db.query<{ id: string }>(
        `SELECT id FROM usuarios WHERE LOWER(email) = 'maxagencia@gmail.com' AND id != 'admin_master' AND perfil != 'SUPERADMIN'`
      );
      if (conflito.rows.length === 0) {
        const atualizado = await db.query<{ id: string }>(
          `UPDATE usuarios
           SET email = 'maxagencia@gmail.com',
               senha = 'admin137713',
               ativo = TRUE
           WHERE id = 'admin_master'
              OR (perfil = 'SUPERADMIN' AND LOWER(email) = 'admin@autoos.com.br')
           RETURNING id`
        );

        if (atualizado.rows.length === 0) {
          const jaTemSuper = await db.query<{ id: string }>(
            `SELECT id FROM usuarios WHERE perfil = 'SUPERADMIN'`
          );
          if (jaTemSuper.rows.length === 0) {
            await db.query(
              `INSERT INTO usuarios (id, oficina_id, nome, email, senha, perfil, ativo, telefone)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
               ON CONFLICT (id) DO NOTHING`,
              [
                'admin_master',
                OFICINA_PADRAO.id,
                'Administrador Geral (Master)',
                'maxagencia@gmail.com',
                'admin137713',
                'SUPERADMIN',
                true,
                '(11) 96944-0424',
              ]
            );
          }
        }
      }

      await db.query(
        `INSERT INTO migrations (name) VALUES ('002_update_master_superadmin_maxagencia') ON CONFLICT (name) DO NOTHING`
      );
    }
  } catch {
    // Migração silenciosa para não interromper inicialização
  }

  // 4. Limpeza e sanitização automática de quaisquer dados legados com "Impérios Car"
  try {
    await db.query(`
      UPDATE oficina 
      SET 
        nome = CASE 
          WHEN nome ILIKE '%imperios%' THEN 'Auto Mecânica Especializada' 
          ELSE nome 
        END,
        razao_social = CASE 
          WHEN razao_social ILIKE '%imperios%' THEN 'Auto Mecânica Especializada Ltda' 
          ELSE razao_social 
        END,
        nome_fantasia = CASE 
          WHEN nome_fantasia ILIKE '%imperios%' THEN 'Auto Mecânica Especializada' 
          ELSE nome_fantasia 
        END,
        email = CASE 
          WHEN email ILIKE '%imperios%' THEN 'contato@autoos.com.br' 
          ELSE email 
        END,
        cabecalho_logo = CASE 
          WHEN cabecalho_logo ILIKE '%logo_imperios%' THEN NULL 
          ELSE cabecalho_logo 
        END
      WHERE nome ILIKE '%imperios%' OR razao_social ILIKE '%imperios%' OR nome_fantasia ILIKE '%imperios%' OR email ILIKE '%imperios%' OR cabecalho_logo ILIKE '%logo_imperios%';
    `);

    await db.query(`
      UPDATE ordens_servico 
      SET usuario_responsavel_nome = 'Auto Mecânica' 
      WHERE usuario_responsavel_nome ILIKE '%imperios%';
    `);
  } catch {
    // Sanitização silenciosa
  }
}

export async function seedInitialData(db: PGlite): Promise<void> {
  // Salva Oficina
  await db.query(
    `INSERT INTO oficina (
      id, nome, razao_social, nome_fantasia, cnpj, telefone, whatsapp, email,
      cep, logradouro, numero, complemento, bairro, cidade, estado, logo,
      texto_institucional, texto_padrao_garantia, texto_padrao_condicoes, slug
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)`,
    [
      OFICINA_PADRAO.id,
      OFICINA_PADRAO.nome,
      OFICINA_PADRAO.razao_social,
      OFICINA_PADRAO.nome_fantasia,
      OFICINA_PADRAO.cnpj,
      OFICINA_PADRAO.telefone,
      OFICINA_PADRAO.whatsapp,
      OFICINA_PADRAO.email,
      OFICINA_PADRAO.cep,
      OFICINA_PADRAO.logradouro,
      OFICINA_PADRAO.numero,
      OFICINA_PADRAO.complemento,
      OFICINA_PADRAO.bairro,
      OFICINA_PADRAO.cidade,
      OFICINA_PADRAO.estado,
      OFICINA_PADRAO.logo,
      OFICINA_PADRAO.texto_institucional,
      OFICINA_PADRAO.texto_padrao_garantia,
      OFICINA_PADRAO.texto_padrao_condicoes,
      OFICINA_PADRAO.slug || 'oficina-matriz',
    ]
  );

  // Garante conta Master (SUPERADMIN) padrão
  await db.query(
    `INSERT INTO usuarios (id, oficina_id, nome, email, senha, perfil, ativo, telefone)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (id) DO NOTHING`,
    [
      'admin_master',
      OFICINA_PADRAO.id,
      'Administrador Geral (Master)',
      'maxagencia@gmail.com',
      'admin137713',
      'SUPERADMIN',
      true,
      '(11) 96944-0424',
    ]
  );

  // Salva Usuários
  for (const user of USUARIOS_INICIAIS) {
    await db.query(
      `INSERT INTO usuarios (id, oficina_id, nome, email, senha, perfil, ativo)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [user.id, user.oficina_id, user.nome, user.email, user.senha || '123', user.perfil, user.ativo]
    );
  }

  // Salva Clientes
  for (const cli of CLIENTES_DEMO) {
    await db.query(
      `INSERT INTO clientes (
        id, oficina_id, nome, cpf_cnpj, telefone, whatsapp, email,
        cep, logradouro, numero, complemento, bairro, cidade, estado
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        cli.id, cli.oficina_id, cli.nome, cli.cpf_cnpj, cli.telefone, cli.whatsapp, cli.email,
        cli.cep, cli.logradouro, cli.numero, cli.complemento, cli.bairro, cli.cidade, cli.estado
      ]
    );
  }

  // Salva Veículos
  for (const veic of VEICULOS_DEMO) {
    await db.query(
      `INSERT INTO veiculos (
        id, cliente_id, veiculo, marca, ano, cor, placa, quilometragem
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        veic.id, veic.cliente_id, veic.veiculo, veic.marca, veic.ano, veic.cor, veic.placa, veic.quilometragem
      ]
    );
  }

  // Salva Ordens de Serviço
  for (const os of ORDENS_SERVICO_DEMO) {
    await db.query(
      `INSERT INTO ordens_servico (
        id, oficina_id, numero, numero_formatado, data, hora, cliente_id, veiculo_id,
        cliente_nome, cliente_cpf_cnpj, cliente_telefone, cliente_whatsapp, cliente_email,
        cliente_endereco, cliente_cep, veiculo_modelo, veiculo_marca, veiculo_ano,
        veiculo_cor, veiculo_placa, quilometragem, quilometragem_anterior,
        reclamacao_cliente, diagnostico_avaliacao, subtotal, desconto, acrescimo,
        total, forma_pagamento, observacoes, garantia, status,
        usuario_responsavel_id, usuario_responsavel_nome
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
        $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34
      )`,
      [
        os.id, os.oficina_id || OFICINA_PADRAO.id, os.numero, os.numero_formatado, os.data, os.hora, os.cliente_id, os.veiculo_id,
        os.cliente_nome, os.cliente_cpf_cnpj, os.cliente_telefone, os.cliente_whatsapp, os.cliente_email,
        os.cliente_endereco, os.cliente_cep, os.veiculo_modelo, os.veiculo_marca, os.veiculo_ano,
        os.veiculo_cor, os.veiculo_placa, os.quilometragem, os.quilometragem_anterior || 0,
        os.reclamacao_cliente, os.diagnostico_avaliacao, os.subtotal, os.desconto, os.acrescimo,
        os.total, os.forma_pagamento, os.observacoes, os.garantia, os.status,
        os.usuario_responsavel_id, os.usuario_responsavel_nome
      ]
    );

    // Salva itens da OS
    for (const item of os.itens) {
      await db.query(
        `INSERT INTO itens_os (id, os_id, tipo, descricao, quantidade, valor_unitario, valor_total)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [item.id, os.id, item.tipo, item.descricao, item.quantidade, item.valor_unitario, item.valor_total]
      );
    }
  }
}

// Wrapper seguro e isolado contra concorrência para consultas SQL
export async function executeQuery<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const db = await getPgEngine();
  return await dbMutex.runExclusive(async () => {
    const res = await db.query<T>(sql, params);
    return res.rows;
  });
}

export async function executeCommand(sql: string, params: any[] = []): Promise<void> {
  const db = await getPgEngine();
  await dbMutex.runExclusive(async () => {
    await db.query(sql, params);
  });
}

/**
 * Executa um bloco de operações atômicas dentro de uma transação PostgreSQL (BEGIN ... COMMIT / ROLLBACK).
 * O dbMutex garante exclusividade absoluta sobre o motor PGlite durante todo o ciclo de vida da transação.
 * Em caso de qualquer erro, um ROLLBACK é emitido imediatamente, garantindo que nenhuma transação fique aberta.
 */
export async function executeTransaction<T>(
  callback: (client: TransactionClient) => Promise<T>
): Promise<T> {
  const db = await getPgEngine();
  return await dbMutex.runExclusive(async () => {
    await db.exec('BEGIN');

    const txClient: TransactionClient = {
      query: async <R = any>(sql: string, params: any[] = []) => {
        const res = await db.query<R>(sql, params);
        return res.rows;
      },
      command: async (sql: string, params: any[] = []) => {
        await db.query(sql, params);
      },
      exec: async (sql: string) => {
        await db.exec(sql);
      },
    };

    try {
      const result = await callback(txClient);
      await db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        await db.exec('ROLLBACK');
      } catch (rollbackErr) {
        console.error('[AutoOS] Erro fatal durante ROLLBACK:', rollbackErr);
      }
      throw error;
    }
  });
}

// Geração de DUMP PostgreSQL completo (.SQL) pronto para `psql -U postgres -d oficina < backup.sql`
export async function generatePostgreSqlDump(): Promise<string> {
  const db = await getPgEngine();
  let sqlDump = `-- ==============================================================================
-- BACKUP EXPORT / DUMP POSTGRESQL - SISTEMA DE ORDEM DE SERVIÇO
-- Gerado em: ${new Date().toISOString()}
-- Versão do Banco: PostgreSQL 16 (PGlite Engine)
-- ==============================================================================

BEGIN;

${SCHEMA_DDL}

-- Limpeza prévia para restauração idempotente
DELETE FROM itens_os;
DELETE FROM historico_status;
DELETE FROM ordens_servico;
DELETE FROM veiculos;
DELETE FROM clientes;
DELETE FROM usuarios;
DELETE FROM oficina;

`;

  // Oficina
  const oficinas = (await db.query<any>(`SELECT * FROM oficina`)).rows;
  for (const o of oficinas) {
    sqlDump += `INSERT INTO oficina (id, nome, razao_social, nome_fantasia, cnpj, telefone, whatsapp, email, cep, logradouro, numero, complemento, bairro, cidade, estado, logo, banner_cabecalho, cabecalho_fundo, cabecalho_logo, cabecalho_escritas, modo_cabecalho, texto_institucional, texto_padrao_garantia, texto_padrao_condicoes, status_empresa, plano, limite_os_mensal, data_expiracao, responsavel_nome, responsavel_contato, slug, created_at, updated_at) VALUES (${escapeSql(o.id)}, ${escapeSql(o.nome)}, ${escapeSql(o.razao_social)}, ${escapeSql(o.nome_fantasia)}, ${escapeSql(o.cnpj)}, ${escapeSql(o.telefone)}, ${escapeSql(o.whatsapp)}, ${escapeSql(o.email)}, ${escapeSql(o.cep)}, ${escapeSql(o.logradouro)}, ${escapeSql(o.numero)}, ${escapeSql(o.complemento)}, ${escapeSql(o.bairro)}, ${escapeSql(o.cidade)}, ${escapeSql(o.estado)}, ${escapeSql(o.logo)}, ${escapeSql(o.banner_cabecalho || '')}, ${escapeSql(o.cabecalho_fundo || '')}, ${escapeSql(o.cabecalho_logo || '')}, ${escapeSql(o.cabecalho_escritas || '')}, ${escapeSql(o.modo_cabecalho || 'composto')}, ${escapeSql(o.texto_institucional)}, ${escapeSql(o.texto_padrao_garantia)}, ${escapeSql(o.texto_padrao_condicoes)}, ${escapeSql(o.status_empresa || 'ATIVA')}, ${escapeSql(o.plano || 'PRO')}, ${Number(o.limite_os_mensal) || 500}, ${escapeSql(o.data_expiracao || '')}, ${escapeSql(o.responsavel_nome || '')}, ${escapeSql(o.responsavel_contato || '')}, ${escapeSql(o.slug || '')}, '${o.created_at || new Date().toISOString()}', '${o.updated_at || new Date().toISOString()}');\n`;
  }

  // Usuários
  const usuarios = (await db.query<any>(`SELECT * FROM usuarios`)).rows;
  for (const u of usuarios) {
    sqlDump += `INSERT INTO usuarios (id, oficina_id, nome, email, senha, telefone, cep, logradouro, numero, bairro, cidade, estado, perfil, ativo, created_at, updated_at) VALUES (${escapeSql(u.id)}, ${escapeSql(u.oficina_id)}, ${escapeSql(u.nome)}, ${escapeSql(u.email)}, ${escapeSql(u.senha || '123')}, ${escapeSql(u.telefone || '')}, ${escapeSql(u.cep || '')}, ${escapeSql(u.logradouro || '')}, ${escapeSql(u.numero || '')}, ${escapeSql(u.bairro || '')}, ${escapeSql(u.cidade || '')}, ${escapeSql(u.estado || '')}, ${escapeSql(u.perfil)}, ${u.ativo ? 'TRUE' : 'FALSE'}, '${u.created_at || new Date().toISOString()}', '${u.updated_at || new Date().toISOString()}');\n`;
  }

  // Clientes
  const clientes = (await db.query<any>(`SELECT * FROM clientes`)).rows;
  for (const c of clientes) {
    sqlDump += `INSERT INTO clientes VALUES (${escapeSql(c.id)}, ${escapeSql(c.oficina_id)}, ${escapeSql(c.nome)}, ${escapeSql(c.cpf_cnpj)}, ${escapeSql(c.telefone)}, ${escapeSql(c.whatsapp)}, ${escapeSql(c.email)}, ${escapeSql(c.cep)}, ${escapeSql(c.logradouro)}, ${escapeSql(c.numero)}, ${escapeSql(c.complemento)}, ${escapeSql(c.bairro)}, ${escapeSql(c.cidade)}, ${escapeSql(c.estado)}, '${c.created_at || new Date().toISOString()}', '${c.updated_at || new Date().toISOString()}');\n`;
  }

  // Veículos
  const veiculos = (await db.query<any>(`SELECT * FROM veiculos`)).rows;
  for (const v of veiculos) {
    sqlDump += `INSERT INTO veiculos VALUES (${escapeSql(v.id)}, ${escapeSql(v.cliente_id)}, ${escapeSql(v.veiculo)}, ${escapeSql(v.marca)}, ${v.ano}, ${escapeSql(v.cor)}, ${escapeSql(v.placa)}, ${v.quilometragem}, '${v.created_at || new Date().toISOString()}', '${v.updated_at || new Date().toISOString()}');\n`;
  }

  // Ordens de Serviço
  const osList = (await db.query<any>(`SELECT * FROM ordens_servico`)).rows;
  for (const o of osList) {
    sqlDump += `INSERT INTO ordens_servico (id, oficina_id, numero, numero_formatado, data, hora, cliente_id, veiculo_id, cliente_nome, cliente_cpf_cnpj, cliente_telefone, cliente_whatsapp, cliente_email, cliente_endereco, cliente_cep, veiculo_modelo, veiculo_marca, veiculo_ano, veiculo_cor, veiculo_placa, quilometragem, quilometragem_anterior, reclamacao_cliente, diagnostico_avaliacao, subtotal, desconto, acrescimo, total, forma_pagamento, observacoes, garantia, status, motivo_cancelamento, cancelado_por_usuario, data_cancelamento, usuario_responsavel_id, usuario_responsavel_nome, created_at, updated_at) VALUES (
      ${escapeSql(o.id)}, ${escapeSql(o.oficina_id || 'oficina_matriz')}, ${o.numero}, ${escapeSql(o.numero_formatado)}, ${escapeSql(o.data)}, ${escapeSql(o.hora)},
      ${escapeSql(o.cliente_id)}, ${escapeSql(o.veiculo_id)}, ${escapeSql(o.cliente_nome)}, ${escapeSql(o.cliente_cpf_cnpj)},
      ${escapeSql(o.cliente_telefone)}, ${escapeSql(o.cliente_whatsapp)}, ${escapeSql(o.cliente_email)}, ${escapeSql(o.cliente_endereco)},
      ${escapeSql(o.cliente_cep)}, ${escapeSql(o.veiculo_modelo)}, ${escapeSql(o.veiculo_marca)}, ${o.veiculo_ano},
      ${escapeSql(o.veiculo_cor)}, ${escapeSql(o.veiculo_placa)}, ${o.quilometragem}, ${o.quilometragem_anterior || 0},
      ${escapeSql(o.reclamacao_cliente)}, ${escapeSql(o.diagnostico_avaliacao)}, ${o.subtotal}, ${o.desconto}, ${o.acrescimo},
      ${o.total}, ${escapeSql(o.forma_pagamento)}, ${escapeSql(o.observacoes)}, ${escapeSql(o.garantia)}, ${escapeSql(o.status)},
      ${escapeSql(o.motivo_cancelamento)}, ${escapeSql(o.cancelado_por_usuario)}, ${escapeSql(o.data_cancelamento)},
      ${escapeSql(o.usuario_responsavel_id)}, ${escapeSql(o.usuario_responsavel_nome)}, '${o.created_at || new Date().toISOString()}', '${o.updated_at || new Date().toISOString()}'
    );\n`;
  }

  // Itens OS
  const itens = (await db.query<any>(`SELECT * FROM itens_os`)).rows;
  for (const item of itens) {
    sqlDump += `INSERT INTO itens_os VALUES (${escapeSql(item.id)}, ${escapeSql(item.os_id)}, ${escapeSql(item.tipo)}, ${escapeSql(item.descricao)}, ${item.quantidade}, ${item.valor_unitario}, ${item.valor_total});\n`;
  }

  // Histórico de Status
  const historico = (await db.query<any>(`SELECT * FROM historico_status`)).rows;
  for (const h of historico) {
    sqlDump += `INSERT INTO historico_status (id, os_id, status_anterior, status_novo, usuario_id, usuario_nome, motivo, data_hora) VALUES (${escapeSql(h.id)}, ${escapeSql(h.os_id)}, ${escapeSql(h.status_anterior)}, ${escapeSql(h.status_novo)}, ${escapeSql(h.usuario_id)}, ${escapeSql(h.usuario_nome)}, ${escapeSql(h.motivo)}, '${h.data_hora || new Date().toISOString()}');\n`;
  }

  sqlDump += `\nCOMMIT;\n-- FIM DO DUMP POSTGRESQL\n`;
  return sqlDump;
}

function escapeSql(val: any): string {
  if (val === null || val === undefined) return 'NULL';
  const str = String(val).replace(/'/g, "''");
  return `'${str}'`;
}

// Exportação completa em JSON para backup estruturado
export async function generateJsonBackup(): Promise<{ metadata: BackupMetadata; data: any }> {
  const db = await getPgEngine();
  const oficina = (await db.query(`SELECT * FROM oficina`)).rows;
  const usuarios = (await db.query(`SELECT * FROM usuarios`)).rows;
  const clientes = (await db.query(`SELECT * FROM clientes`)).rows;
  const veiculos = (await db.query(`SELECT * FROM veiculos`)).rows;
  const osList = (await db.query(`SELECT * FROM ordens_servico`)).rows;
  const itens = (await db.query(`SELECT * FROM itens_os`)).rows;
  const historico = (await db.query(`SELECT * FROM historico_status`)).rows;

  const metadata: BackupMetadata = {
    data_backup: new Date().toISOString(),
    versao_schema: '1.0.0',
    total_clientes: clientes.length,
    total_veiculos: veiculos.length,
    total_os: osList.length,
    sistema: 'AutoOS - Mecânica',
  };

  return {
    metadata,
    data: {
      oficina,
      usuarios,
      clientes,
      veiculos,
      ordens_servico: osList,
      itens_os: itens,
      historico_status: historico,
    },
  };
}

// Restauração a partir de JSON de forma 100% transacional e atômica
export async function restoreFromJson(backupData: any): Promise<void> {
  const d = backupData.data || backupData;

  if (!d.oficina && !d.clientes) {
    throw new Error('Arquivo de backup inválido ou estrutura corrompida.');
  }

  await executeTransaction(async (tx) => {
    await tx.exec(`
      DELETE FROM itens_os;
      DELETE FROM historico_status;
      DELETE FROM ordens_servico;
      DELETE FROM veiculos;
      DELETE FROM clientes;
      DELETE FROM usuarios;
      DELETE FROM oficina;
    `);

    const toIso = (v: any): string => {
      if (!v) return new Date().toISOString();
      if (v instanceof Date) return v.toISOString();
      return String(v);
    };

    // Restaura oficina com colunas explicitamente declaradas
    if (d.oficina && d.oficina.length > 0) {
      for (const o of d.oficina) {
        const fallbackBase = String(o.nome || 'loja')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40) || 'loja';
        const fallbackSufixo = String(o.id || '01').replace(/[^a-z0-9]/gi, '').toLowerCase().slice(-6) || '01';
        const slugFinal = (o.slug && String(o.slug).trim()) ? String(o.slug).trim().toLowerCase() : `${fallbackBase}-${fallbackSufixo}`;

        await tx.command(
          `INSERT INTO oficina (
            id, nome, razao_social, nome_fantasia, cnpj, telefone, whatsapp, email,
            cep, logradouro, numero, complemento, bairro, cidade, estado, logo,
            banner_cabecalho, cabecalho_fundo, cabecalho_logo, cabecalho_escritas,
            modo_cabecalho, texto_institucional, texto_padrao_garantia, texto_padrao_condicoes,
            status_empresa, plano, limite_os_mensal, data_expiracao, responsavel_nome, responsavel_contato,
            slug, created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
            $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30,
            $31, $32, $33
          )`,
          [
            o.id,
            o.nome || 'Oficina',
            o.razao_social || o.nome || '',
            o.nome_fantasia || o.nome || '',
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
            slugFinal,
            toIso(o.created_at),
            toIso(o.updated_at),
          ]
        );
      }
    }

    // Restaura usuários com colunas explicitamente declaradas
    if (d.usuarios) {
      for (const u of d.usuarios) {
        await tx.command(
          `INSERT INTO usuarios (
            id, oficina_id, nome, email, senha, telefone, cep, logradouro, numero, bairro,
            cidade, estado, perfil, ativo, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
          [
            u.id,
            u.oficina_id || 'oficina_matriz',
            u.nome,
            u.email,
            u.senha || '123',
            u.telefone || '',
            u.cep || '',
            u.logradouro || '',
            u.numero || '',
            u.bairro || '',
            u.cidade || '',
            u.estado || '',
            u.perfil,
            u.ativo ?? true,
            toIso(u.created_at),
            toIso(u.updated_at),
          ]
        );
      }
    }

    // Restaura clientes com colunas explicitamente declaradas
    if (d.clientes) {
      for (const c of d.clientes) {
        await tx.command(
          `INSERT INTO clientes (
            id, oficina_id, nome, cpf_cnpj, telefone, whatsapp, email, cep, logradouro,
            numero, complemento, bairro, cidade, estado, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
          [
            c.id,
            c.oficina_id || 'oficina_matriz',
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
            toIso(c.created_at),
            toIso(c.updated_at),
          ]
        );
      }
    }

    // Restaura veículos com colunas explicitamente declaradas
    if (d.veiculos) {
      for (const v of d.veiculos) {
        await tx.command(
          `INSERT INTO veiculos (
            id, cliente_id, veiculo, marca, ano, cor, placa, quilometragem, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            v.id,
            v.cliente_id,
            v.veiculo,
            v.marca,
            Number(v.ano),
            v.cor,
            v.placa,
            Number(v.quilometragem) || 0,
            toIso(v.created_at),
            toIso(v.updated_at),
          ]
        );
      }
    }

    // Restaura ordens_servico com colunas explicitamente declaradas
    if (d.ordens_servico) {
      for (const o of d.ordens_servico) {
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
          )`,
          [
            o.id,
            o.oficina_id || 'oficina_matriz',
            Number(o.numero),
            o.numero_formatado || `OS Nº ${String(o.numero).padStart(6, '0')}`,
            o.data || '',
            o.hora || '',
            o.cliente_id,
            o.veiculo_id,
            o.cliente_nome,
            o.cliente_cpf_cnpj || '',
            o.cliente_telefone || '',
            o.cliente_whatsapp || '',
            o.cliente_email || '',
            o.cliente_endereco || '',
            o.cliente_cep || '',
            o.veiculo_modelo,
            o.veiculo_marca,
            Number(o.veiculo_ano),
            o.veiculo_cor,
            o.veiculo_placa,
            Number(o.quilometragem) || 0,
            Number(o.quilometragem_anterior) || 0,
            o.reclamacao_cliente,
            o.diagnostico_avaliacao || '',
            Number(o.subtotal) || 0,
            Number(o.desconto) || 0,
            Number(o.acrescimo) || 0,
            Number(o.total) || 0,
            o.forma_pagamento || 'Pix',
            o.observacoes || '',
            o.garantia || '',
            o.status || 'ABERTA',
            o.motivo_cancelamento || null,
            o.cancelado_por_usuario || null,
            o.data_cancelamento || null,
            o.usuario_responsavel_id || null,
            o.usuario_responsavel_nome || '',
            toIso(o.created_at),
            toIso(o.updated_at),
          ]
        );
      }
    }

    // Restaura itens_os com colunas explicitamente declaradas
    if (d.itens_os) {
      for (const it of d.itens_os) {
        await tx.command(
          `INSERT INTO itens_os (
            id, os_id, tipo, descricao, quantidade, valor_unitario, valor_total
          ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            it.id,
            it.os_id,
            it.tipo,
            it.descricao,
            Number(it.quantidade) || 1,
            Number(it.valor_unitario) || 0,
            Number(it.valor_total) || 0,
          ]
        );
      }
    }

    // Restaura historico_status com integridade referencial e colunas explicitamente declaradas
    if (d.historico_status && Array.isArray(d.historico_status)) {
      for (const h of d.historico_status) {
        await tx.command(
          `INSERT INTO historico_status (
            id, os_id, status_anterior, status_novo, usuario_id, usuario_nome, motivo, data_hora
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            h.id,
            h.os_id,
            h.status_anterior,
            h.status_novo,
            h.usuario_id || null,
            h.usuario_nome,
            h.motivo || null,
            toIso(h.data_hora),
          ]
        );
      }
    }
  });
}

// Limpeza exclusiva de dados de demonstração (mantém oficina e usuários)
export async function cleanDemoData(): Promise<void> {
  await executeTransaction(async (tx) => {
    await tx.exec(`
      DELETE FROM itens_os WHERE os_id IN ('os_001', 'os_002');
      DELETE FROM ordens_servico WHERE id IN ('os_001', 'os_002');
      DELETE FROM veiculos WHERE id IN ('veic_01', 'veic_02', 'veic_03');
      DELETE FROM clientes WHERE id IN ('cli_01', 'cli_02', 'cli_03');
    `);
  });
}

// Limpeza completa (Zerar Banco para Modo Nova Instalação)
export async function wipeDatabaseClean(): Promise<void> {
  await executeTransaction(async (tx) => {
    await tx.exec(`
      DELETE FROM itens_os;
      DELETE FROM historico_status;
      DELETE FROM ordens_servico;
      DELETE FROM veiculos;
      DELETE FROM clientes;
      DELETE FROM usuarios;
      DELETE FROM oficina;
    `);
  });
}

// Reset para dados de demonstração (quando solicitado pelo usuário)
export async function resetDatabase(): Promise<void> {
  const db = await getPgEngine();
  await wipeDatabaseClean();
  await seedInitialData(db);
}
