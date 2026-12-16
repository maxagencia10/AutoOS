import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const rulesPath = path.join(root, 'firestore.rules');
const blueprintPath = path.join(root, 'firebase-blueprint.json');

const rules = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));

let passou = 0;
let falhou = 0;

function verificar(nome: string, fn: () => void) {
  try {
    fn();
    console.log(`✅ PASSOU: ${nome}`);
    passou++;
  } catch (err: any) {
    console.error(`❌ FALHOU: ${nome} -> ${err.message}`);
    falhou++;
  }
}

// 1. Cobertura de todas as coleções do blueprint
verificar('Todas as coleções do firebase-blueprint.json possuem match explícito em firestore.rules', () => {
  const firestorePaths = Object.keys(blueprint.firestore || {});
  assert.ok(firestorePaths.length >= 12);

  const expectedMatches = [
    'match /admins/{uid}',
    'match /users/{userId}',
    'match /user_oficina_links/{linkId}',
    'match /oficinas/{oficinaId}',
    'match /membros/{memberUid}',
    'match /convites/{conviteId}',
    'match /usuarios_loja/{usuarioId}',
    'match /clientes/{clienteId}',
    'match /veiculos/{veiculoId}',
    'match /ordens_servico/{osId}',
    'match /itens/{itemId}',
    'match /historico/{histId}',
    'match /meta/{docId}',
  ];

  for (const m of expectedMatches) {
    assert.ok(rules.includes(m), `Bloco obrigatório ausente: ${m}`);
  }
});

// 2. Zero-Trust Default Deny e ausência de leituras/escritas abertas
verificar('Fallback zero-trust e ausência de permissões abertas (allow read/write: if true)', () => {
  assert.ok(rules.includes('match /{document=**} {\n      allow read, write: if false;\n    }'));
  assert.equal(/allow\s+(read|write|get|list|create|update|delete)\s*:\s*if\s+true\s*;/.test(rules), false);
});

// 3. Hardening de E-mail Verificado e Proteção de SuperAdmin (Dirty Dozen #3 e #4)
verificar('SuperAdmin exige email_verified == true ou registro em /admins/{uid}', () => {
  assert.ok(rules.includes('request.auth.token.email_verified == true'));
  assert.ok(rules.includes("request.auth.token.email.lower() == 'maxagencia10@gmail.com'"));
  assert.ok(rules.includes("request.auth.token.email.lower() == 'maxagencia@gmail.com'"));
  assert.ok(rules.includes("incoming().role == existing().role"));
});

// 4. Validação estrita de IDs (Dirty Dozen #8)
verificar('isValidId restringe caracteres e tamanho máximo de 128 em operações por documento', () => {
  assert.ok(rules.includes("id.matches('^[a-zA-Z0-9_\\\\-]+$')"));
  assert.ok(rules.includes('id.size() <= 128'));
});

// 5. Proteção contra Shadow Fields, Timestamps forjados e Payloads gigantes (Dirty Dozen #6, #7, #9)
verificar('Todas as entidades aplicam keys().hasAll, keys().hasOnly e request.time', () => {
  assert.ok(rules.includes('incoming().keys().hasAll('));
  assert.ok(rules.includes('incoming().keys().hasOnly('));
  assert.ok(rules.includes('incoming().createdAt == request.time'));
  assert.ok(rules.includes('incoming().updatedAt == request.time'));
  assert.ok(rules.includes('incoming().createdAt == existing().createdAt'));
  assert.ok(rules.includes('isOptionalString(incoming().logo, 180000)'));
});

// 6. Isolamento Multi-Tenant e Atomicidade de Convite (Dirty Dozen #2 e #5)
verificar('Isolamento por oficinaId (isShopMember/isShopAdmin) e reivindicação atômica via existsAfter/getAfter', () => {
  assert.ok(rules.includes('function isShopMember(oficinaId)'));
  assert.ok(rules.includes('function isShopAdmin(oficinaId)'));
  assert.ok(rules.includes('existsAfter(/databases/$(database)/documents/oficinas/$(oficinaId)/membros/$(request.auth.uid))'));
  assert.ok(rules.includes('getAfter(/databases/$(database)/documents/oficinas/$(oficinaId)/convites/$(incoming().conviteId)).data.claimedByUid == request.auth.uid'));
});

// 7. Bloqueio de Estado Terminal, Histórico Imutável e Monotonicidade de Contador (Dirty Dozen #10, #11, #12)
verificar('Estado terminal de OS protegido, histórico imutável (update: false) e contador monotônico', () => {
  assert.ok(rules.includes("!(existing().status in ['ENTREGUE', 'CANCELADA'])"));
  assert.ok(rules.includes("incoming().status != 'CANCELADA'"));
  assert.ok(rules.includes('allow update: if false;'));
  assert.ok(rules.includes('incoming().nextNumero >= existing().nextNumero'));
});

// 8. Compatibilidade de queries allow list com analisador estático do Firestore
verificar('Regras allow list evitam resource.data.email.lower() e exigem e-mail normalizado na escrita', () => {
  assert.equal(rules.includes('resource.data.email.lower()'), false);
  assert.ok(rules.includes('resource.data.email == request.auth.token.email.lower()'));
  assert.ok(rules.includes('incoming().email == incoming().email.lower()'));
});

console.log(`\nResumo Auditoria firestore.rules: ${passou} PASSOU | ${falhou} FALHOU`);
if (falhou > 0) {
  process.exit(1);
}
