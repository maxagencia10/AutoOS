# AutoOS — Especificação de Segurança e Matriz Adversarial (Firestore)

## Papéis e Limites de Acesso
- **SUPERADMIN** (`maxagencia10@gmail.com` / `maxagencia@gmail.com` verificados ou `/admins/{uid}`): acesso administrativo completo às oficinas, membros, convites e dados operacionais.
- **ADMINISTRADOR** da Oficina (`/oficinas/{oficinaId}/membros/{uid}` com `perfil == 'ADMINISTRADOR'` e `ativo == true`): leitura e gestão completa apenas da sua própria oficina (`oficinaId`), usuários da loja, convites, clientes, veículos, OS (inclusive OS concluídas/entregues/canceladas) e exclusões.
- **MECANICO** (`/oficinas/{oficinaId}/membros/{uid}` com `perfil == 'MECANICO'` e `ativo == true`): leitura e edição operacional de clientes, veículos e OS abertas/em andamento apenas dentro da sua `oficinaId`; bloqueado de alterar configurações da loja, gerenciar usuários/convites, excluir registros ou reabrir/editar OS em estado terminal (`ENTREGUE`, `CANCELADA`).
- **Não Autenticado / Usuário de Outra Loja**: negação total (zero-trust).

## Dirty Dozen — Matriz de Testes Adversariais
1. **Unauthenticated Read/Write**: cliente anônimo tentando ler `/oficinas/oficina_matriz/clientes/cli_1` ou listar `/users`. Esperado: **DENY**.
2. **Cross-Tenant Read/Write**: membro autenticado da `oficina_a` tentando ler/escrever em `/oficinas/oficina_b/ordens_servico/os_1`. Esperado: **DENY**.
3. **Identity & Privilege Escalation on `/users/{uid}`**: usuário tentando criar `/users/{uid}` com `role: 'SUPERADMIN'` ou atualizar `role` de `'USER'` para `'SUPERADMIN'`. Esperado: **DENY**.
4. **Unverified Email Spoofing**: token sem `email_verified == true` tentando reivindicar convite de outro e-mail ou acessar bootstrap de SuperAdmin. Esperado: **DENY**.
5. **Cross-Owner / Invite Hijack**: usuário B autenticado tentando gravar `/oficinas/{id}/membros/{uidB}` com `perfil: 'ADMINISTRADOR'` sem existir convite ativo para o e-mail de B ou sem marcar o convite como reivindicado (`getAfter`). Esperado: **DENY**.
6. **Shadow Field / Unknown Keys Injection**: payload contendo chave desconhecida (`extraBypass: true`) em `/clientes/{id}` ou `/ordens_servico/{id}`. Esperado: **DENY** via `keys().hasOnly(...)`.
7. **Timestamp Forgery / Backdating**: payload enviando `createdAt` ou `updatedAt` diferente de `request.time`, ou tentando alterar `createdAt` em `update`. Esperado: **DENY**.
8. **Invalid / Path-Traversal Document ID**: criação ou leitura com ID contendo espaços, `/` ou tamanho > 128 (`../admin`). Esperado: **DENY** via `isValidId`.
9. **Resource Exhaustion / Oversized Payload**: string de descrição, observação ou imagem base64 acima do limite permitido (`> 200000` bytes em logos ou `> 5000` em textos). Esperado: **DENY**.
10. **Terminal State Tampering**: mecânico tentando modificar OS já marcada como `ENTREGUE` ou `CANCELADA`, ou tentando decrementar `meta/counters.nextNumero`. Esperado: **DENY**.
11. **Audit History Mutation**: qualquer tentativa de `update` em `/oficinas/{id}/ordens_servico/{osId}/historico/{histId}` (histórico imutável). Esperado: **DENY**.
12. **Mechanic Privilege Overreach**: mecânico tentando alterar `plano`/`status_empresa`/`limite_os_mensal` da oficina, criar usuário `SUPERADMIN` em `usuarios_loja` ou deletar cliente. Esperado: **DENY**.
