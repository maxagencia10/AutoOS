import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { Usuario, OficinaConfig } from '../types';
import { UsuarioRepository, SistemaRepository, OficinaRepository } from '../services/dbRepository';
import { extrairParametrosConvite, gerarPathLoja, gerarTokenConvite, isRotaPortalMaster, gerarPathAdminGeral } from '../utils/conviteSaaS';
import { autenticarUsuarioComVinculo, resolverLojaAlvoPorUrl } from '../services/authAccessService';
import {
  signInWithGoogle,
  signInWithEmailPasswordCloud,
  registerAndVerifyEmailPasswordCloud,
  resendCloudVerificationEmail,
  sendCloudPasswordReset,
  linkPasswordToCurrentCloudUser,
  translateFirebaseAuthError,
  logOutFirebase,
  subscribeFirebaseAuth,
  auth,
} from '../firebase';
import {
  bootstrapCloudSyncAfterLogin,
  CloudSyncBootstrapResult,
  isMasterCloudEmail,
  pullOficinaFromCloud,
  stopCloudSync,
  syncAllLocalStoresToCloud,
} from '../services/firestoreSyncService';

export interface LoginAdminGeralResult {
  sucesso: boolean;
  mensagem?: string;
  usuario?: Usuario;
  precisaVerificarEmail?: boolean;
  provedorDesabilitado?: boolean;
  podeRedefinirSenha?: boolean;
}

interface AuthContextType {
  usuarioAtual: Usuario | null;
  usuariosDisponiveis: Usuario[];
  oficinaAtiva: OficinaConfig | null;
  oficinasDisponiveis: OficinaConfig[];
  isSuperAdmin: boolean;
  isAdmin: boolean;
  isMecanico: boolean;
  isPortalLoja: boolean;
  isPortalMaster: boolean;
  irParaLoginGeral: () => void;
  erroPortalLoja: string | null;
  carregando: boolean;
  isInstalado: boolean;
  isAutenticado: boolean;
  verificarInstalacao: () => Promise<boolean>;
  trocarUsuario: (usuarioId: string) => void;
  selecionarOficina: (oficinaId: string) => Promise<void>;
  recarregarUsuarios: () => Promise<void>;
  recarregarOficinas: () => Promise<void>;
  promoverParaSuperAdmin: (usuarioId?: string) => Promise<void>;
  loginUsuario: (
    identificador: string,
    senhaDigitada: string
  ) => Promise<{ sucesso: boolean; mensagem?: string; usuario?: Usuario; isPrimeiroAcesso?: boolean }>;
  loginAdminGeral: (
    identificador: string,
    senha?: string,
    tentarNuvem?: boolean
  ) => Promise<LoginAdminGeralResult>;
  enviarRedefinicaoSenhaNuvem: (email: string) => Promise<{ sucesso: boolean; mensagem: string }>;
  reenviarVerificacaoNuvem: (
    identificador: string,
    senha?: string
  ) => Promise<{
    sucesso: boolean;
    mensagem: string;
    alreadyVerified?: boolean;
    precisaGoogleOuReset?: boolean;
  }>;
  loginComGoogleNuvem: (
    modoMaster?: boolean
  ) => Promise<{ sucesso: boolean; mensagem?: string; usuario?: Usuario; isPrimeiroAcesso?: boolean }>;
  sincronizarNuvemAgora: () => Promise<{ sucesso: boolean; mensagem: string }>;
  desconectarGoogleNuvem: () => Promise<void>;
  cloudUserEmail: string | null;
  cloudSyncAtivo: boolean;
  sincronizandoNuvem: boolean;
  ultimaSincronizacaoNuvem: string | null;
  logout: () => void;
  sairAdminGeral: () => void;
  podeCancelarOS: boolean;
  podeGerenciarOficina: boolean;
  podeGerenciarUsuarios: boolean;
  zerarParaNovaInstalacao: () => Promise<void>;
  definirUsuarioAposInstalacao: (admin: Usuario, redirecionarParaLogin?: boolean) => void;
  testarLoginLojista: (oficinaId: string, email?: string) => void;
  modalCadastroAdminLojaAberto: boolean;
  setModalCadastroAdminLojaAberto: (aberto: boolean) => void;
  urlBasePublica: string;
  setUrlBasePublica: (url: string) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [usuariosDisponiveis, setUsuariosDisponiveis] = useState<Usuario[]>([]);
  const [usuarioAtual, setUsuarioAtual] = useState<Usuario | null>(null);
  const [oficinasDisponiveis, setOficinasDisponiveis] = useState<OficinaConfig[]>([]);
  const [oficinaAtiva, setOficinaAtiva] = useState<OficinaConfig | null>(null);
  const [isPortalLoja, setIsPortalLoja] = useState<boolean>(false);
  const [isPortalMaster, setIsPortalMaster] = useState<boolean>(() => isRotaPortalMaster());
  const [erroPortalLoja, setErroPortalLoja] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [isInstalado, setIsInstalado] = useState<boolean>(true);
  const [modalCadastroAdminLojaAberto, setModalCadastroAdminLojaAberto] = useState<boolean>(false);
  const [cloudUserEmail, setCloudUserEmail] = useState<string | null>(null);
  const [sincronizandoNuvem, setSincronizandoNuvem] = useState<boolean>(false);
  const [ultimaSincronizacaoNuvem, setUltimaSincronizacaoNuvem] = useState<string | null>(null);
  const autenticandoGoogleRef = useRef<boolean>(false);
  const ultimoEnvioVerificacaoRef = useRef<number>(0);

  // Domínio oficial de produção configurado para https://auto-os-gold.vercel.app
  const DOMINIO_OFICIAL_PADRAO = 'https://auto-os-gold.vercel.app';

  const [urlBasePublica, setUrlBasePublicaState] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const salva = localStorage.getItem('autoos_url_publica');
      if (salva && !salva.includes('seu-autoos') && !salva.includes('run.app') && !salva.includes('localhost')) {
        return salva;
      }
      const origin = window.location.origin;
      if (origin.includes('run.app') || origin.includes('localhost') || origin.includes('127.0.0.1') || origin.includes('seu-autoos')) {
        return DOMINIO_OFICIAL_PADRAO;
      }
      return origin || DOMINIO_OFICIAL_PADRAO;
    }
    return DOMINIO_OFICIAL_PADRAO;
  });

  const setUrlBasePublica = (url: string) => {
    let limpa = url.trim().replace(/\/+$/, '');
    if (limpa && !limpa.startsWith('http://') && !limpa.startsWith('https://')) {
      limpa = 'https://' + limpa;
    }
    const finalUrl = limpa || DOMINIO_OFICIAL_PADRAO;
    setUrlBasePublicaState(finalUrl);
    if (typeof window !== 'undefined') {
      localStorage.setItem('autoos_url_publica', finalUrl);
    }
  };

  const verificarInstalacao = async (): Promise<boolean> => {
    try {
      const instalado = await SistemaRepository.isInstalado();
      setIsInstalado(instalado);
      return instalado;
    } catch (e) {
      console.error('Erro ao verificar status de instalação:', e);
      return true;
    }
  };

  const recarregarOficinas = async () => {
    try {
      const list = await OficinaRepository.getAll();
      setOficinasDisponiveis(list);

      const salvaId = localStorage.getItem('autoos_oficina_ativa_id');
      if (salvaId && list.some((o) => o.id === salvaId)) {
        setOficinaAtiva(list.find((o) => o.id === salvaId) || list[0] || null);
      } else if (list.length > 0) {
        setOficinaAtiva(list[0]);
        localStorage.setItem('autoos_oficina_ativa_id', list[0].id);
      }
    } catch (e) {
      console.warn('Erro ao carregar lista de oficinas:', e);
    }
  };

  const selecionarOficina = async (oficinaId: string) => {
    // Se o usuário logado não for SUPERADMIN, ele não pode alternar para oficinas alheias
    if (usuarioAtual && usuarioAtual.perfil !== 'SUPERADMIN' && usuarioAtual.oficina_id && usuarioAtual.oficina_id !== oficinaId) {
      console.warn('Acesso restrito: usuário lojista não pode acessar outras lojas.');
      return;
    }
    const of = oficinasDisponiveis.find((o) => o.id === oficinaId) || (await OficinaRepository.getById(oficinaId));
    if (of) {
      setOficinaAtiva(of);
      localStorage.setItem('autoos_oficina_ativa_id', of.id);
    }
  };

  const finalizarSessaoCloud = async (
    syncRes: CloudSyncBootstrapResult
  ): Promise<{ sucesso: boolean; mensagem?: string; usuario?: Usuario; isPrimeiroAcesso?: boolean }> => {
    if (syncRes.erroAcesso) {
      await logOutFirebase().catch(() => {});
      setCloudUserEmail(null);
      setErroPortalLoja(syncRes.erroAcesso);
      return { sucesso: false, mensagem: syncRes.erroAcesso };
    }

    const emailLower = syncRes.email.trim().toLowerCase();
    setCloudUserEmail(emailLower);
    setUltimaSincronizacaoNuvem(new Date().toISOString());
    setErroPortalLoja(null);

    // Garante/resolve o usuário correspondente no PGlite local
    const todosUsers = await UsuarioRepository.getAll();
    let localUser: Usuario | undefined;

    if (syncRes.isMaster) {
      localUser =
        todosUsers.find((u) => u.perfil === 'SUPERADMIN' && u.email.toLowerCase() === emailLower) ||
        todosUsers.find((u) => u.perfil === 'SUPERADMIN');

      if (!localUser) {
        localUser = await UsuarioRepository.create({
          id: 'admin_master',
          oficina_id: syncRes.resolvedOficinaId || 'oficina_matriz',
          nome: syncRes.nome || 'Administrador Geral (Master)',
          email: emailLower,
          senha: emailLower === 'maxagencia10@gmail.com' ? '7Tek137713@' : 'google-cloud-auth',
          perfil: 'SUPERADMIN',
          ativo: true,
        });
      }
    } else if (syncRes.resolvedOficinaId) {
      localUser = todosUsers.find(
        (u) => u.email.toLowerCase() === emailLower && u.oficina_id === syncRes.resolvedOficinaId
      );
      if (!localUser) {
        localUser = await UsuarioRepository.garantirUsuarioAdmin({
          oficina_id: syncRes.resolvedOficinaId,
          nome: syncRes.nome,
          email: emailLower,
          senha: 'google-cloud-auth',
          perfil: syncRes.perfilLocal,
        });
      }
    }

    if (!localUser) {
      return {
        sucesso: false,
        mensagem: 'Não foi possível localizar ou criar o perfil local desta conta.',
      };
    }

    const [usersAtualizados, oficinasAtualizadas] = await Promise.all([
      UsuarioRepository.getAll(),
      OficinaRepository.getAll(),
    ]);
    setUsuariosDisponiveis(usersAtualizados);
    setOficinasDisponiveis(oficinasAtualizadas);
    setIsInstalado(true);
    setUsuarioAtual(localUser);
    localStorage.setItem('autoos_usuario_sessao', localUser.id);

    if (localUser.perfil === 'SUPERADMIN') {
      const ofPrincipal =
        oficinasAtualizadas.find((o) => o.id === syncRes.resolvedOficinaId) ||
        oficinasAtualizadas[0] ||
        null;
      if (ofPrincipal) {
        setOficinaAtiva(ofPrincipal);
        localStorage.setItem('autoos_oficina_ativa_id', ofPrincipal.id);
      }
      setIsPortalLoja(false);
      setIsPortalMaster(true);
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', gerarPathAdminGeral());
      }
    } else {
      const ofLoja =
        oficinasAtualizadas.find((o) => o.id === localUser!.oficina_id) ||
        oficinasAtualizadas[0] ||
        null;
      if (ofLoja) {
        setOficinaAtiva(ofLoja);
        localStorage.setItem('autoos_oficina_ativa_id', ofLoja.id);
        setIsPortalLoja(true);
        setIsPortalMaster(false);
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', gerarPathLoja(ofLoja));
        }
      }
    }

    return { sucesso: true, usuario: localUser, isPrimeiroAcesso: false };
  };

  const recarregarUsuarios = async () => {
    try {
      setErroPortalLoja(null);
      const portalMasterDetectado = isRotaPortalMaster();
      setIsPortalMaster(portalMasterDetectado);
      const { tokenData, urlOficina, urlSlug, isPortalLoja: portalLojaDetectado } = extrairParametrosConvite();
      setIsPortalLoja(portalLojaDetectado);

      let urlForcarLogin = false;
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        urlForcarLogin =
          urlParams.get('login') === '1' ||
          urlParams.get('auth') === '1' ||
          urlParams.get('logout') === '1';
      }

      // Validação prévia do link da loja
      const resolucaoUrl = await resolverLojaAlvoPorUrl();
      if (resolucaoUrl.erroValidacao) {
        setErroPortalLoja(resolucaoUrl.erroValidacao);
        setUsuarioAtual(null);
        localStorage.removeItem('autoos_usuario_sessao');
      }

      let [instalado, list, oficinas] = await Promise.all([
        SistemaRepository.isInstalado(),
        UsuarioRepository.getAll(),
        OficinaRepository.getAll(),
      ]);

      // Validação somente-leitura para token de convite em cold-start (sem gravar no banco antes do login)
      if (tokenData && !resolucaoUrl.erroValidacao) {
        const emailToken = tokenData.email.trim().toLowerCase();
        const conflitoOutraLoja = list.find(
          (u) => u.email.toLowerCase() === emailToken && u.oficina_id !== tokenData.oid
        );
        if (conflitoOutraLoja) {
          setErroPortalLoja(
            `Acesso negado: o e-mail "${tokenData.email}" pertence a outra loja e não pode acessar esta unidade.`
          );
        }
      }

      // Sanitização em tempo de execução para remover qualquer menção legada a Impérios Car
      oficinas = oficinas.map((o) => {
        if (
          o.nome?.toLowerCase().includes('imperios') ||
          o.nome_fantasia?.toLowerCase().includes('imperios') ||
          o.razao_social?.toLowerCase().includes('imperios')
        ) {
          return {
            ...o,
            nome: o.nome.replace(/imp[eé]rios\s*car/gi, 'Auto Mecânica Especializada').trim(),
            razao_social: o.razao_social
              ? o.razao_social.replace(/imp[eé]rios\s*car/gi, 'Auto Mecânica Especializada').trim()
              : 'Auto Mecânica Especializada Ltda',
            nome_fantasia: o.nome_fantasia
              ? o.nome_fantasia.replace(/imp[eé]rios\s*car/gi, 'Auto Mecânica Especializada').trim()
              : 'Auto Mecânica Especializada',
            email: o.email?.toLowerCase().includes('imperios') ? 'contato@autoos.com.br' : o.email,
          };
        }
        return o;
      });

      setIsInstalado(instalado);
      setUsuariosDisponiveis(list);
      setOficinasDisponiveis(oficinas);

      // Identifica a loja alvo da URL (/loja/:slug ou ?oficina=)
      let lojaAlvoUrl: OficinaConfig | null = null;
      if (portalLojaDetectado) {
        lojaAlvoUrl =
          oficinas.find(
            (o) =>
              (urlOficina && o.id.toLowerCase() === urlOficina.toLowerCase()) ||
              (urlSlug && o.slug?.toLowerCase() === urlSlug.toLowerCase())
          ) || null;

        if (lojaAlvoUrl) {
          setOficinaAtiva(lojaAlvoUrl);
          localStorage.setItem('autoos_oficina_ativa_id', lojaAlvoUrl.id);
        } else {
          // Em dispositivo novo na nuvem, a loja pode ainda não estar no PGlite local antes da autenticação Google.
          // Não exibir erro prematuro antes da verificação/sincronização em nuvem.
          setOficinaAtiva(null);
        }
      } else if (oficinas.length > 0) {
        const salvaId = localStorage.getItem('autoos_oficina_ativa_id');
        const escolhida = salvaId ? oficinas.find((o) => o.id === salvaId) : null;
        const oficinaFinal = escolhida || oficinas[0];
        setOficinaAtiva(oficinaFinal);
        localStorage.setItem('autoos_oficina_ativa_id', oficinaFinal.id);
      }

      if (!instalado || list.length === 0) {
        setUsuarioAtual(null);
        return;
      }

      // Se URL explicitamente pediu login (?login=1 / ?convite=), derruba sessão local anterior
      if (urlForcarLogin || tokenData) {
        setUsuarioAtual(null);
        localStorage.removeItem('autoos_usuario_sessao');
        return;
      }

      // Tenta recuperar sessão salva ativa
      const sessaoId = localStorage.getItem('autoos_usuario_sessao');
      const userSalvo = sessaoId ? list.find((u) => u.id === sessaoId && u.ativo) : null;

      if (userSalvo) {
        // Se acessou a rota específica da Administração Geral (/admin), bloqueia reaproveitamento de sessão de lojista comum
        if (portalMasterDetectado && userSalvo.perfil !== 'SUPERADMIN') {
          setUsuarioAtual(null);
          localStorage.removeItem('autoos_usuario_sessao');
          return;
        }

        // Se estamos em um link específico de loja (/loja/:slug ou ?oficina=)
        if (portalLojaDetectado) {
          const pertenceALojaAlvo =
            lojaAlvoUrl &&
            userSalvo.perfil !== 'SUPERADMIN' &&
            userSalvo.oficina_id === lojaAlvoUrl.id &&
            lojaAlvoUrl.status_empresa !== 'BLOQUEADA' &&
            lojaAlvoUrl.status_empresa !== 'CANCELADA';

          if (!pertenceALojaAlvo) {
            // Sessão é de outra loja ou SUPERADMIN -> NUNCA aproveita sessão cruzada!
            setUsuarioAtual(null);
            localStorage.removeItem('autoos_usuario_sessao');
            return;
          }

          setUsuarioAtual(userSalvo);
          setOficinaAtiva(lojaAlvoUrl);
          localStorage.setItem('autoos_oficina_ativa_id', lojaAlvoUrl!.id);
          return;
        }

        // Sem link específico de loja (acesso na raiz): valida status da loja se não for SUPERADMIN
        if (userSalvo.perfil !== 'SUPERADMIN' && userSalvo.oficina_id) {
          const ofUser = oficinas.find((o) => o.id === userSalvo.oficina_id);
          if (!ofUser || ofUser.status_empresa === 'BLOQUEADA' || ofUser.status_empresa === 'CANCELADA') {
            setUsuarioAtual(null);
            localStorage.removeItem('autoos_usuario_sessao');
            return;
          }
          setOficinaAtiva(ofUser);
          localStorage.setItem('autoos_oficina_ativa_id', ofUser.id);
        }

        setUsuarioAtual(userSalvo);
        return;
      }

      // Sem sessão salva -> permanece deslogado na tela de Login (nunca faz auto-login local silencioso)
      setUsuarioAtual(null);
    } catch (err) {
      console.error('Erro ao carregar usuários:', err);
    } finally {
      setCarregando(false);
    }
  };

  const promoverParaSuperAdmin = async (usuarioId?: string) => {
    const idAlvo = usuarioId || usuarioAtual?.id;
    if (!idAlvo) return;
    try {
      await UsuarioRepository.promoverParaSuperAdmin(idAlvo);
      await recarregarUsuarios();
    } catch (e: any) {
      console.error('Erro ao promover para Super Admin:', e);
      throw e;
    }
  };

  useEffect(() => {
    recarregarUsuarios();
    if (typeof window !== 'undefined') {
      let ativo = true;
      const handlePopState = () => {
        recarregarUsuarios();
      };
      const handleCloudUpdated = () => {
        setUltimaSincronizacaoNuvem(new Date().toISOString());
        void recarregarOficinas();
        void UsuarioRepository.getAll().then(setUsuariosDisponiveis).catch(() => {});
      };
      window.addEventListener('popstate', handlePopState);
      window.addEventListener('autoos:cloud-updated', handleCloudUpdated);

      const unsubAuth = subscribeFirebaseAuth((fbUser) => {
        if (!ativo) return;

        // Se o login interativo via popup está em andamento, ele próprio finalizará a sessão
        if (autenticandoGoogleRef.current) return;

        if (!fbUser?.email) {
          setCloudUserEmail(null);
          stopCloudSync();
          return;
        }

        const emailLower = fbUser.email.trim().toLowerCase();
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('logout') === '1' || !fbUser.emailVerified) {
          stopCloudSync();
          void logOutFirebase().catch(() => {});
          setCloudUserEmail(null);
          return;
        }

        setCloudUserEmail(emailLower);

        // Retomada automática zero-clique na nuvem ao abrir o link da loja (/loja/:slug) ou /admin
        void (async () => {
          setSincronizandoNuvem(true);
          try {
            const resolvidoUrl = await resolverLojaAlvoPorUrl();
            if (!ativo) return;
            if (resolvidoUrl.erroValidacao) {
              setErroPortalLoja(resolvidoUrl.erroValidacao);
              stopCloudSync();
              await logOutFirebase().catch(() => {});
              setCloudUserEmail(null);
              return;
            }

            const portalMasterAtual = isRotaPortalMaster();
            const portalLojaAtual = resolvidoUrl.isPortalLoja && !portalMasterAtual;

            if (portalMasterAtual && !isMasterCloudEmail(emailLower)) {
              setErroPortalLoja(
                `Acesso negado: a conta "${emailLower}" não possui permissão de Administrador Geral (Master).`
              );
              stopCloudSync();
              await logOutFirebase().catch(() => {});
              setCloudUserEmail(null);
              return;
            }

            if (portalLojaAtual) {
              if (isMasterCloudEmail(emailLower)) {
                stopCloudSync();
                await logOutFirebase().catch(() => {});
                setCloudUserEmail(null);
                return;
              }
              const emailVinculado = (
                resolvidoUrl.tokenData?.email ||
                resolvidoUrl.urlEmail ||
                ''
              )
                .trim()
                .toLowerCase();
              if (emailVinculado && emailVinculado !== emailLower) {
                setErroPortalLoja(
                  `Acesso negado: este link está vinculado ao usuário "${emailVinculado}".`
                );
                stopCloudSync();
                await logOutFirebase().catch(() => {});
                setCloudUserEmail(null);
                return;
              }
            }

            const oficinaHintId =
              resolvidoUrl.lojaAlvo?.id ||
              resolvidoUrl.tokenData?.oid ||
              resolvidoUrl.urlOficina ||
              null;

            const syncRes = await bootstrapCloudSyncAfterLogin(
              oficinaHintId,
              resolvidoUrl.urlSlug
            );
            if (!ativo) return;

            await finalizarSessaoCloud(syncRes);
          } catch (e) {
            console.warn('Aviso ao retomar sessão em nuvem automaticamente:', e);
          } finally {
            if (ativo) {
              setSincronizandoNuvem(false);
              setCarregando(false);
            }
          }
        })();
      });

      return () => {
        ativo = false;
        window.removeEventListener('popstate', handlePopState);
        window.removeEventListener('autoos:cloud-updated', handleCloudUpdated);
        unsubAuth();
        stopCloudSync();
      };
    }
  }, []);

  const trocarUsuario = (usuarioId: string) => {
    // Somente SUPERADMIN pode alternar usuário livremente pela barra superior
    if (usuarioAtual?.perfil !== 'SUPERADMIN') {
      console.warn('Apenas o Administrador Geral (SUPERADMIN) pode alternar usuários.');
      return;
    }
    const user = usuariosDisponiveis.find((u) => u.id === usuarioId);
    if (user) {
      setUsuarioAtual(user);
      localStorage.setItem('autoos_usuario_sessao', user.id);
      if (user.oficina_id && user.perfil !== 'SUPERADMIN') {
        selecionarOficina(user.oficina_id);
      }
    }
  };

  const loginAdminGeral = async (
    identificador: string,
    senhaDigitada?: string,
    tentarNuvem = false
  ): Promise<LoginAdminGeralResult> => {
    try {
      // Impede login master caso o navegador esteja travado em um link exclusivo de loja
      const { isPortalLoja: portalAtivo } = extrairParametrosConvite();
      if (portalAtivo) {
        return {
          sucesso: false,
          mensagem: 'O Portal Master não pode ser acessado através de um link exclusivo de loja.',
        };
      }

      const todos = await UsuarioRepository.getAll();
      const idLimpo = identificador.trim().toLowerCase();
      const senhaLimpa = (senhaDigitada || '').trim();

      if (!idLimpo || !senhaLimpa) {
        return { sucesso: false, mensagem: 'Informe o e-mail e a senha do Administrador Geral.' };
      }

      const alvo = todos.find(
        (u) =>
          u.email.toLowerCase() === idLimpo ||
          u.id.toLowerCase() === idLimpo ||
          u.nome.toLowerCase() === idLimpo
      );

      if (alvo && alvo.perfil !== 'SUPERADMIN') {
        return {
          sucesso: false,
          mensagem: 'Acesso negado: esta conta é de loja e não possui permissão de Administrador Geral (Master).',
        };
      }

      if (alvo && !alvo.ativo) {
        return { sucesso: false, mensagem: 'Este administrador está desativado no sistema.' };
      }

      const emailParaNuvem = (alvo?.email || idLimpo).trim().toLowerCase();

      if (!tentarNuvem) {
        if (!alvo) {
          return { sucesso: false, mensagem: 'Usuário administrador não encontrado com este e-mail.' };
        }
        const senhaEsperada = (alvo.senha || '').trim();
        if (!senhaEsperada || senhaEsperada !== senhaLimpa) {
          return { sucesso: false, mensagem: 'Senha incorreta para o Administrador Geral.' };
        }

        setUsuarioAtual(alvo);
        localStorage.setItem('autoos_usuario_sessao', alvo.id);
        setIsPortalMaster(true);
        setIsPortalLoja(false);
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', gerarPathAdminGeral());
        }
        await recarregarUsuarios();
        return { sucesso: true, usuario: alvo };
      }

      // Fluxo de Login em Nuvem via Firebase Auth (E-mail e Senha)
      if (!emailParaNuvem.includes('@')) {
        return {
          sucesso: false,
          mensagem: 'Informe o e-mail completo do Administrador Geral para autenticar na nuvem.',
        };
      }

      if (!isMasterCloudEmail(emailParaNuvem) && !alvo) {
        return {
          sucesso: false,
          mensagem: 'Acesso negado: este e-mail não possui permissão de Administrador Geral (Master) na nuvem.',
        };
      }

      setSincronizandoNuvem(true);
      autenticandoGoogleRef.current = true;
      try {
        let fbUser;
        try {
          fbUser = await signInWithEmailPasswordCloud(emailParaNuvem, senhaLimpa);
        } catch (authErr: any) {
          const code = String(authErr?.code || '');

          if (code === 'auth/operation-not-allowed') {
            return {
              sucesso: false,
              provedorDesabilitado: true,
              mensagem:
                'O provedor "E-mail/Senha" ainda não está ativado no Firebase Authentication deste projeto. Ative-o no Firebase Console (Authentication → Sign-in method → E-mail/senha) ou clique em "Entrar com Google" acima para acessar a nuvem.',
            };
          }

          // Se as credenciais conferem com o Master local mas o usuário ainda não existe no Firebase E-mail/Senha, cria e envia verificação
          if (
            (code === 'auth/user-not-found' || code === 'auth/invalid-credential') &&
            alvo &&
            (alvo.senha || '').trim() === senhaLimpa &&
            senhaLimpa.length >= 6
          ) {
            try {
              await registerAndVerifyEmailPasswordCloud(emailParaNuvem, senhaLimpa);
              await logOutFirebase().catch(() => {});
              return {
                sucesso: false,
                precisaVerificarEmail: true,
                mensagem: `Conta de nuvem criada para ${emailParaNuvem}! Enviamos um link de confirmação para o seu e-mail. Confirme o link recebido e tente novamente (ou entre agora clicando em "Entrar com Google").`,
              };
            } catch (createErr: any) {
              const createCode = String(createErr?.code || '');
              if (createCode === 'auth/operation-not-allowed') {
                return {
                  sucesso: false,
                  provedorDesabilitado: true,
                  mensagem:
                    'O provedor "E-mail/Senha" ainda não está ativado no Firebase Authentication deste projeto. Ative-o no Firebase Console (Authentication → Sign-in method → E-mail/senha) ou clique em "Entrar com Google" acima.',
                };
              }
              if (createCode === 'auth/email-already-in-use') {
                return {
                  sucesso: false,
                  podeRedefinirSenha: true,
                  mensagem: `O e-mail ${emailParaNuvem} já está registrado na nuvem (por exemplo, via Google), mas com outra senha ou sem senha definida. Clique em "Entrar com Google" acima ou use "Definir/redefinir senha na nuvem".`,
                };
              }
              return {
                sucesso: false,
                mensagem: translateFirebaseAuthError(createErr),
              };
            }
          }

          return {
            sucesso: false,
            podeRedefinirSenha: code === 'auth/invalid-credential' || code === 'auth/wrong-password',
            mensagem: translateFirebaseAuthError(authErr),
          };
        }

        if (!fbUser.emailVerified) {
          const agora = Date.now();
          let enviouAgora = false;
          let erroEnvioVerificacao = '';
          if (agora - ultimoEnvioVerificacaoRef.current > 60000) {
            try {
              await resendCloudVerificationEmail(fbUser);
              ultimoEnvioVerificacaoRef.current = agora;
              enviouAgora = true;
            } catch (sendErr: any) {
              enviouAgora = false;
              erroEnvioVerificacao = translateFirebaseAuthError(sendErr);
            }
          }
          await logOutFirebase().catch(() => {});
          return {
            sucesso: false,
            precisaVerificarEmail: true,
            mensagem: enviouAgora
              ? `Sua conta ${emailParaNuvem} conectou no Firebase, mas ainda não está com o e-mail verificado. Enviamos agora um link de verificação para sua caixa de entrada (confira também Promoções e Spam). Clique no link recebido e tente entrar novamente, ou clique em "Entrar com Google" acima.`
              : erroEnvioVerificacao
              ? `O e-mail ${emailParaNuvem} ainda não está verificado e o Firebase recusou o envio automático do link: ${erroEnvioVerificacao} Clique em "Reenviar link de verificação" abaixo ou use "Entrar com Google" para liberar o acesso imediatamente.`
              : `O e-mail ${emailParaNuvem} ainda aguarda confirmação no Firebase (verifique sua Caixa de Entrada e Spam). Caso não tenha recebido, aguarde alguns segundos e clique em "Reenviar link de verificação" — ou use "Entrar com Google" acima.`,
          };
        }

        const fbEmailLower = (fbUser.email || emailParaNuvem).trim().toLowerCase();
        if (!isMasterCloudEmail(fbEmailLower)) {
          await logOutFirebase().catch(() => {});
          return {
            sucesso: false,
            mensagem: `Acesso negado: a conta "${fbEmailLower}" não possui permissão Master nas regras da nuvem.`,
          };
        }

        try {
          const syncRes = await bootstrapCloudSyncAfterLogin(null, null);
          const sessaoRes = await finalizarSessaoCloud(syncRes);

          // Mantém a senha local alinhada com a senha validada na nuvem
          if (sessaoRes.sucesso && sessaoRes.usuario && (sessaoRes.usuario.senha || '').trim() !== senhaLimpa) {
            await UsuarioRepository.update(sessaoRes.usuario.id, { senha: senhaLimpa }).catch(() => {});
          }

          return sessaoRes;
        } catch (syncErr: any) {
          await logOutFirebase().catch(() => {});
          return {
            sucesso: false,
            mensagem: translateFirebaseAuthError(syncErr),
          };
        }
      } finally {
        autenticandoGoogleRef.current = false;
        setSincronizandoNuvem(false);
      }
    } catch (e: any) {
      return { sucesso: false, mensagem: translateFirebaseAuthError(e) || e.message || 'Erro ao realizar login.' };
    }
  };

  const enviarRedefinicaoSenhaNuvem = async (
    email: string
  ): Promise<{ sucesso: boolean; mensagem: string }> => {
    const emailLimpo = email.trim().toLowerCase();
    if (!emailLimpo || !emailLimpo.includes('@')) {
      return { sucesso: false, mensagem: 'Informe um e-mail válido para enviar o link de senha.' };
    }
    try {
      await sendCloudPasswordReset(emailLimpo);
      return {
        sucesso: true,
        mensagem: `Link para definir/redefinir sua senha na nuvem enviado para ${emailLimpo}. Verifique sua caixa de entrada e spam.`,
      };
    } catch (err: any) {
      return {
        sucesso: false,
        mensagem: translateFirebaseAuthError(err),
      };
    }
  };

  const reenviarVerificacaoNuvem = async (
    identificador: string,
    senhaDigitada?: string
  ): Promise<{
    sucesso: boolean;
    mensagem: string;
    alreadyVerified?: boolean;
    precisaGoogleOuReset?: boolean;
  }> => {
    const idLimpo = identificador.trim().toLowerCase();
    const senhaLimpa = (senhaDigitada || '').trim();
    if (!idLimpo || !idLimpo.includes('@')) {
      return {
        sucesso: false,
        mensagem: 'Informe o e-mail completo do Administrador Geral para reenviar o link.',
      };
    }

    const todos = await UsuarioRepository.getAll();
    const alvo = todos.find(
      (u) =>
        u.email.toLowerCase() === idLimpo ||
        u.id.toLowerCase() === idLimpo ||
        u.nome.toLowerCase() === idLimpo
    );
    const emailParaNuvem = (alvo?.email || idLimpo).trim().toLowerCase();

    if (!isMasterCloudEmail(emailParaNuvem) && alvo?.perfil !== 'SUPERADMIN') {
      return {
        sucesso: false,
        mensagem: 'Apenas o e-mail do Administrador Geral (Master) pode receber este link de acesso em nuvem.',
      };
    }

    if (!senhaLimpa) {
      return {
        sucesso: false,
        mensagem: 'Informe a senha de acesso no campo acima para autenticar o envio do link (ou use "Definir/redefinir senha na nuvem").',
      };
    }

    setSincronizandoNuvem(true);
    autenticandoGoogleRef.current = true;
    try {
      try {
        const fbUser = await signInWithEmailPasswordCloud(emailParaNuvem, senhaLimpa);
        if (fbUser.emailVerified) {
          await logOutFirebase().catch(() => {});
          return {
            sucesso: true,
            alreadyVerified: true,
            mensagem: `O e-mail ${emailParaNuvem} já está verificado no Firebase! Clique em "Entrar na Nuvem com E-mail e Senha" para acessar agora.`,
          };
        }

        await resendCloudVerificationEmail(fbUser);
        ultimoEnvioVerificacaoRef.current = Date.now();
        await logOutFirebase().catch(() => {});
        return {
          sucesso: true,
          mensagem: `Link de verificação reenviado agora pelo Firebase para ${emailParaNuvem}! Confira Caixa de Entrada, Promoções e Spam.`,
        };
      } catch (authErr: any) {
        const code = String(authErr?.code || '');
        if (
          (code === 'auth/user-not-found' || code === 'auth/invalid-credential') &&
          alvo &&
          (alvo.senha || '').trim() === senhaLimpa &&
          senhaLimpa.length >= 6
        ) {
          try {
            await registerAndVerifyEmailPasswordCloud(emailParaNuvem, senhaLimpa);
            ultimoEnvioVerificacaoRef.current = Date.now();
            await logOutFirebase().catch(() => {});
            return {
              sucesso: true,
              mensagem: `Conta criada no Firebase e link de verificação enviado para ${emailParaNuvem}! Confira Caixa de Entrada, Promoções e Spam.`,
            };
          } catch (createErr: any) {
            const createCode = String(createErr?.code || '');
            if (createCode === 'auth/email-already-in-use') {
              await sendCloudPasswordReset(emailParaNuvem);
              return {
                sucesso: true,
                precisaGoogleOuReset: true,
                mensagem: `A conta ${emailParaNuvem} já existia no Firebase (via Google ou com outra senha). Enviamos um link de definição/redefinição de senha para ${emailParaNuvem}: ao confirmar esse link, a senha será ativada e verificada automaticamente.`,
              };
            }
            return {
              sucesso: false,
              mensagem: translateFirebaseAuthError(createErr),
            };
          }
        }

        return {
          sucesso: false,
          precisaGoogleOuReset: code === 'auth/invalid-credential' || code === 'auth/wrong-password',
          mensagem: translateFirebaseAuthError(authErr),
        };
      }
    } catch (err: any) {
      return {
        sucesso: false,
        mensagem: translateFirebaseAuthError(err),
      };
    } finally {
      autenticandoGoogleRef.current = false;
      setSincronizandoNuvem(false);
    }
  };

  const loginUsuario = async (
    identificador: string,
    senhaDigitada: string
  ): Promise<{ sucesso: boolean; mensagem?: string; usuario?: Usuario; isPrimeiroAcesso?: boolean }> => {
    try {
      const resultado = await autenticarUsuarioComVinculo(identificador, senhaDigitada);
      if (!resultado.sucesso || !resultado.usuario) {
        return { sucesso: false, mensagem: resultado.mensagem || 'Falha na autenticação.' };
      }

      const user = resultado.usuario;
      const oficinaUser = resultado.oficina || null;

      // Atualiza listas em memória caso o cold-start tenha provisionado a loja/usuário
      const [usersAtualizados, oficinasAtualizadas] = await Promise.all([
        UsuarioRepository.getAll(),
        OficinaRepository.getAll(),
      ]);
      setUsuariosDisponiveis(usersAtualizados);
      setOficinasDisponiveis(oficinasAtualizadas);

      setUsuarioAtual(user);
      localStorage.setItem('autoos_usuario_sessao', user.id);

      if (user.perfil !== 'SUPERADMIN' && oficinaUser) {
        const ofRecente = oficinasAtualizadas.find((o) => o.id === oficinaUser.id) || oficinaUser;
        setOficinaAtiva(ofRecente);
        localStorage.setItem('autoos_oficina_ativa_id', ofRecente.id);
        setIsPortalLoja(true);
        setIsPortalMaster(false);
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', gerarPathLoja(ofRecente));
        }
      } else if (typeof window !== 'undefined') {
        setIsPortalLoja(false);
        const manterAdmin = user.perfil === 'SUPERADMIN' && isRotaPortalMaster();
        setIsPortalMaster(manterAdmin);
        window.history.replaceState({}, '', manterAdmin ? gerarPathAdminGeral() : '/');
      }

      return {
        sucesso: true,
        usuario: user,
        isPrimeiroAcesso: resultado.isPrimeiroAcesso,
      };
    } catch (e: any) {
      return { sucesso: false, mensagem: e.message || 'Erro ao realizar login.' };
    }
  };

  const loginComGoogleNuvem = async (
    modoMaster = false
  ): Promise<{ sucesso: boolean; mensagem?: string; usuario?: Usuario; isPrimeiroAcesso?: boolean }> => {
    setSincronizandoNuvem(true);
    autenticandoGoogleRef.current = true;
    try {
      const fbUser = await signInWithGoogle();
      const emailLower = (fbUser.email || '').trim().toLowerCase();
      if (!emailLower || !fbUser.emailVerified) {
        await logOutFirebase();
        return {
          sucesso: false,
          mensagem: 'Sua conta Google precisa possuir um e-mail verificado.',
        };
      }

      const resolvidoUrl = await resolverLojaAlvoPorUrl();
      if (resolvidoUrl.erroValidacao) {
        await logOutFirebase();
        return { sucesso: false, mensagem: resolvidoUrl.erroValidacao };
      }

      const portalMasterAtual = modoMaster || isRotaPortalMaster();
      const portalLojaAtual = resolvidoUrl.isPortalLoja && !portalMasterAtual;

      if (portalMasterAtual && !isMasterCloudEmail(emailLower)) {
        await logOutFirebase();
        return {
          sucesso: false,
          mensagem: `Acesso negado: a conta "${emailLower}" não possui permissão de Administrador Geral (Master).`,
        };
      }

      if (portalLojaAtual) {
        if (isMasterCloudEmail(emailLower)) {
          await logOutFirebase();
          return {
            sucesso: false,
            mensagem: 'Este link é exclusivo para usuários da loja. Contas Master devem entrar pelo Portal Master (/admin).',
          };
        }
        const emailVinculado = (resolvidoUrl.tokenData?.email || resolvidoUrl.urlEmail || '').trim().toLowerCase();
        if (emailVinculado && emailVinculado !== emailLower) {
          await logOutFirebase();
          return {
            sucesso: false,
            mensagem: `Acesso negado: este link está vinculado ao usuário "${emailVinculado}".`,
          };
        }
      }

      if (portalMasterAtual || isMasterCloudEmail(emailLower)) {
        try {
          const todosLocais = await UsuarioRepository.getAll();
          const masterLocal =
            todosLocais.find(
              (u) => u.perfil === 'SUPERADMIN' && u.email.trim().toLowerCase() === emailLower
            ) || todosLocais.find((u) => u.perfil === 'SUPERADMIN');
          const senhaParaVincular = (masterLocal?.senha || '').trim();
          if (senhaParaVincular.length >= 6) {
            await linkPasswordToCurrentCloudUser(emailLower, senhaParaVincular);
          }
        } catch {
          // Vínculo auxiliar de senha não deve bloquear o acesso Google já verificado
        }
      }

      const oficinaHintId = resolvidoUrl.lojaAlvo?.id || resolvidoUrl.tokenData?.oid || resolvidoUrl.urlOficina || null;
      const syncRes = await bootstrapCloudSyncAfterLogin(oficinaHintId, resolvidoUrl.urlSlug);
      return await finalizarSessaoCloud(syncRes);
    } catch (err: any) {
      return {
        sucesso: false,
        mensagem: translateFirebaseAuthError(err) || 'Não foi possível concluir o login Google para sincronização.',
      };
    } finally {
      autenticandoGoogleRef.current = false;
      setSincronizandoNuvem(false);
    }
  };

  const sincronizarNuvemAgora = async (): Promise<{ sucesso: boolean; mensagem: string }> => {
    setSincronizandoNuvem(true);
    try {
      if (!auth?.currentUser) {
        const resLogin = await loginComGoogleNuvem(isSuperAdmin);
        if (!resLogin.sucesso) {
          return { sucesso: false, mensagem: resLogin.mensagem || 'Login Google cancelado.' };
        }
        return {
          sucesso: true,
          mensagem: 'Sincronização em nuvem ativada e dados atualizados!',
        };
      }

      const alvoOficina = isSuperAdmin ? undefined : oficinaAtiva?.id;
      await syncAllLocalStoresToCloud(alvoOficina);
      if (alvoOficina) {
        await pullOficinaFromCloud(alvoOficina);
      } else {
        await bootstrapCloudSyncAfterLogin(oficinaAtiva?.id || null);
      }
      await recarregarOficinas();
      const users = await UsuarioRepository.getAll();
      setUsuariosDisponiveis(users);
      setUltimaSincronizacaoNuvem(new Date().toISOString());
      return {
        sucesso: true,
        mensagem: 'Dados sincronizados com a nuvem com sucesso!',
      };
    } catch (err: any) {
      return {
        sucesso: false,
        mensagem: err?.message || 'Erro ao sincronizar dados com a nuvem.',
      };
    } finally {
      setSincronizandoNuvem(false);
    }
  };

  const desconectarGoogleNuvem = async (): Promise<void> => {
    stopCloudSync();
    await logOutFirebase();
    setCloudUserEmail(null);
  };

  const logout = () => {
    const eraLojista = usuarioAtual?.perfil !== 'SUPERADMIN';
    const oficinaAtual = oficinaAtiva;
    const estavaPortalMaster = isPortalMaster || isRotaPortalMaster();
    stopCloudSync();
    void logOutFirebase().catch(() => {});
    setCloudUserEmail(null);
    setUsuarioAtual(null);
    localStorage.removeItem('autoos_usuario_sessao');
    if (typeof window !== 'undefined') {
      if (eraLojista && oficinaAtual) {
        setIsPortalLoja(true);
        setIsPortalMaster(false);
        window.history.replaceState({}, '', gerarPathLoja(oficinaAtual));
      } else if (!eraLojista && estavaPortalMaster) {
        setIsPortalLoja(false);
        setIsPortalMaster(true);
        window.history.replaceState({}, '', gerarPathAdminGeral());
      } else {
        setIsPortalLoja(false);
        setIsPortalMaster(false);
        window.history.replaceState({}, '', '/');
      }
    }
  };

  const irParaLoginGeral = () => {
    setIsPortalMaster(false);
    setIsPortalLoja(false);
    setErroPortalLoja(null);
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/');
    }
  };

  const sairAdminGeral = () => {
    logout();
  };

  const definirUsuarioAposInstalacao = (admin: Usuario, redirecionarParaLogin: boolean = true) => {
    setUsuariosDisponiveis([admin]);
    setIsInstalado(true);
    recarregarOficinas();

    if (redirecionarParaLogin) {
      localStorage.removeItem('autoos_usuario_sessao');
      setUsuarioAtual(null);
    } else {
      setUsuarioAtual(admin);
      localStorage.setItem('autoos_usuario_sessao', admin.id);
    }
  };

  const zerarParaNovaInstalacao = async () => {
    setCarregando(true);
    try {
      stopCloudSync();
      await SistemaRepository.zerarParaNovaInstalacao();
      setUsuarioAtual(null);
      setUsuariosDisponiveis([]);
      setOficinasDisponiveis([]);
      setOficinaAtiva(null);
      setIsPortalLoja(false);
      setIsInstalado(false);
      localStorage.removeItem('autoos_usuario_sessao');
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', '/');
      }
    } finally {
      setCarregando(false);
    }
  };

  const testarLoginLojista = (oficinaId: string, email?: string) => {
    const of = oficinasDisponiveis.find((o) => o.id === oficinaId) || oficinaAtiva;
    const userAlvo = email
      ? usuariosDisponiveis.find((u) => u.oficina_id === oficinaId && u.email.toLowerCase() === email.toLowerCase())
      : usuariosDisponiveis.find((u) => u.oficina_id === oficinaId && u.perfil !== 'SUPERADMIN');

    stopCloudSync();
    void logOutFirebase().catch(() => {});
    setCloudUserEmail(null);
    localStorage.removeItem('autoos_usuario_sessao');
    setUsuarioAtual(null);

    if (of) {
      setOficinaAtiva(of);
      localStorage.setItem('autoos_oficina_ativa_id', of.id);
    }

    if (typeof window !== 'undefined' && of) {
      const slugPath = gerarPathLoja(of);
      const url = new URL(window.location.origin + slugPath);
      url.searchParams.set('login', '1');
      url.searchParams.set('oficina', of.id);
      if (userAlvo) {
        url.searchParams.set('email', userAlvo.email);
        const token = gerarTokenConvite({
          oid: of.id,
          slug: of.slug,
          uid: userAlvo.id,
          perfil: userAlvo.perfil,
          escopo: 'LOJA',
          nome: of.nome,
          email: userAlvo.email,
          senha: userAlvo.senha || 'auto123',
          adminNome: userAlvo.nome,
          plano: of.plano || 'PRO',
          limite: of.limite_os_mensal || 500,
        });
        url.searchParams.set('convite', token);
      } else if (email) {
        url.searchParams.set('email', email);
      }
      window.history.pushState({}, '', url.toString());
      setErroPortalLoja(null);
      setIsPortalMaster(false);
      setIsPortalLoja(true);
    }
  };

  const isAutenticado = !!usuarioAtual;
  const isSuperAdmin = usuarioAtual?.perfil === 'SUPERADMIN';
  const isAdmin =
    isSuperAdmin ||
    usuarioAtual?.perfil?.toString().trim().toUpperCase() === 'ADMINISTRADOR' ||
    (!!usuarioAtual && usuarioAtual?.perfil?.toString().trim().toUpperCase() !== 'MECANICO');
  const isMecanico = !isSuperAdmin && usuarioAtual?.perfil?.toString().trim().toUpperCase() === 'MECANICO';

  return (
    <AuthContext.Provider
      value={{
        usuarioAtual,
        usuariosDisponiveis,
        oficinaAtiva,
        oficinasDisponiveis,
        isSuperAdmin,
        isAdmin,
        isMecanico,
        isPortalLoja,
        isPortalMaster,
        irParaLoginGeral,
        erroPortalLoja,
        carregando,
        isInstalado,
        isAutenticado,
        verificarInstalacao,
        trocarUsuario,
        selecionarOficina,
        recarregarUsuarios,
        recarregarOficinas,
        promoverParaSuperAdmin,
        loginUsuario,
        loginAdminGeral,
        enviarRedefinicaoSenhaNuvem,
        reenviarVerificacaoNuvem,
        loginComGoogleNuvem,
        sincronizarNuvemAgora,
        desconectarGoogleNuvem,
        cloudUserEmail,
        cloudSyncAtivo: Boolean(cloudUserEmail),
        sincronizandoNuvem,
        ultimaSincronizacaoNuvem,
        logout,
        sairAdminGeral,
        podeCancelarOS: isAdmin,
        podeGerenciarOficina: isAdmin,
        podeGerenciarUsuarios: isAdmin,
        zerarParaNovaInstalacao,
        definirUsuarioAposInstalacao,
        testarLoginLojista,
        modalCadastroAdminLojaAberto,
        setModalCadastroAdminLojaAberto,
        urlBasePublica,
        setUrlBasePublica,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser utilizado dentro de um AuthProvider');
  }
  return context;
}
