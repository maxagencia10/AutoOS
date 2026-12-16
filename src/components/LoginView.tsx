import React, { useState, useEffect } from 'react';
import {
  Wrench,
  Lock,
  Mail,
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  Crown,
  Store,
  ShieldCheck,
  Cloud,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Usuario } from '../types';
import { extrairParametrosConvite, DadosConviteLoja } from '../utils/conviteSaaS';
import { isMasterCloudEmail } from '../services/firestoreSyncService';

interface LoginViewProps {
  onLoginSucesso?: (usuario: Usuario, isPrimeiroAcesso?: boolean) => void;
  onIrParaAdminGeral?: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({ onLoginSucesso, onIrParaAdminGeral }) => {
  const {
    loginUsuario,
    loginAdminGeral,
    enviarRedefinicaoSenhaNuvem,
    reenviarVerificacaoNuvem,
    loginComGoogleNuvem,
    sincronizandoNuvem,
    usuariosDisponiveis,
    oficinasDisponiveis,
    oficinaAtiva,
    selecionarOficina,
    isPortalLoja: isPortalLojaContext,
    isPortalMaster,
    irParaLoginGeral,
    erroPortalLoja,
  } = useAuth();

  const [identificador, setIdentificador] = useState('');
  const [senha, setSenha] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [mostrarLoginLocal, setMostrarLoginLocal] = useState(() => isPortalMaster);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [sucessoMsg, setSucessoMsg] = useState('');
  const [podeRedefinirSenha, setPodeRedefinirSenha] = useState(false);
  const [precisaVerificarEmail, setPrecisaVerificarEmail] = useState(false);
  const [avisoVerificacao, setAvisoVerificacao] = useState('');

  // Identifica parâmetros da URL (/loja/:slug, ?oficina=ID, ?email=EMAIL, ?convite=TOKEN)
  const [oficinaUrlNome, setOficinaUrlNome] = useState<string | null>(null);
  const [oficinaUrlPlano, setOficinaUrlPlano] = useState<string | null>(null);
  const [oficinaUrlSlug, setOficinaUrlSlug] = useState<string | null>(null);
  const [emailVinculadoLink, setEmailVinculadoLink] = useState<string | null>(null);
  const [isAcessoLojistaConvite, setIsAcessoLojistaConvite] = useState<boolean>(false);
  const [conviteData, setConviteData] = useState<DadosConviteLoja | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (isPortalMaster) {
        setConviteData(null);
        setIsAcessoLojistaConvite(false);
        setOficinaUrlNome(null);
        setOficinaUrlSlug(null);
        setEmailVinculadoLink(null);
        setMostrarLoginLocal(true);
        return;
      }

      const { tokenData, urlOficina, urlSlug, urlEmail, isPortalLoja } = extrairParametrosConvite();

      if (tokenData) {
        setConviteData(tokenData);
        setIsAcessoLojistaConvite(true);
        setIdentificador(tokenData.email);
        setEmailVinculadoLink(tokenData.email.toLowerCase());
        setOficinaUrlNome(tokenData.nome);
        setOficinaUrlPlano(tokenData.plano || 'PRO');
        setOficinaUrlSlug(tokenData.slug || urlSlug);
        selecionarOficina(tokenData.oid);
      } else {
        setConviteData(null);
        if (urlEmail) {
          setIdentificador(urlEmail);
          setEmailVinculadoLink(urlEmail.toLowerCase());
        } else {
          setEmailVinculadoLink(null);
        }

        if (isPortalLoja) {
          setIsAcessoLojistaConvite(true);
          const ofAlvo = oficinasDisponiveis.find(
            (o) =>
              (urlOficina && o.id.toLowerCase() === urlOficina.toLowerCase()) ||
              (urlSlug && o.slug?.toLowerCase() === urlSlug.toLowerCase())
          );
          if (ofAlvo) {
            setOficinaUrlNome(ofAlvo.nome);
            setOficinaUrlPlano(ofAlvo.plano || 'PRO');
            setOficinaUrlSlug(ofAlvo.slug || urlSlug);
            selecionarOficina(ofAlvo.id);
          } else {
            setOficinaUrlNome(null);
            setOficinaUrlSlug(urlSlug);
          }
        } else {
          setIsAcessoLojistaConvite(false);
          setOficinaUrlNome(null);
          setOficinaUrlSlug(null);
        }
      }
    }
  }, [oficinasDisponiveis, isPortalMaster, isPortalLojaContext]);

  useEffect(() => {
    if (erroPortalLoja) {
      setErro(erroPortalLoja);
    }
  }, [erroPortalLoja]);

  const executarLoginMaster = async (tentarNuvem: boolean) => {
    const idUsar = identificador.trim();
    if (!idUsar) {
      setErro('Informe seu e-mail de administrador.');
      return;
    }
    if (!senha.trim()) {
      setErro('Informe sua senha de acesso.');
      return;
    }

    setCarregando(true);
    setErro('');
    setSucessoMsg('');
    setPodeRedefinirSenha(false);
    setPrecisaVerificarEmail(false);
    setAvisoVerificacao('');

    try {
      const resMaster = await loginAdminGeral(idUsar, senha, tentarNuvem);
      if (resMaster.sucesso && resMaster.usuario) {
        setSucessoMsg(
          tentarNuvem
            ? 'Acesso Master em nuvem autorizado! Abrindo Administração Geral...'
            : 'Acesso offline local autorizado! Abrindo Administração Geral...'
        );
        const masterUser = resMaster.usuario;
        setTimeout(() => {
          if (onLoginSucesso) {
            onLoginSucesso(masterUser, false);
          }
        }, 350);
      } else {
        setPodeRedefinirSenha(Boolean(resMaster.podeRedefinirSenha));
        if (resMaster.precisaVerificarEmail) {
          setPrecisaVerificarEmail(true);
          setAvisoVerificacao(resMaster.mensagem || 'Confirme o link de verificação enviado ao seu e-mail.');
        } else {
          setErro(resMaster.mensagem || 'Credenciais inválidas para o Administrador Geral.');
        }
      }
    } catch (err: any) {
      setErro(err.message || 'Erro ao processar login.');
    } finally {
      setCarregando(false);
    }
  };

  const handleEnviarRedefinicao = async () => {
    setCarregando(true);
    setErro('');
    setSucessoMsg('');
    setAvisoVerificacao('');
    try {
      const res = await enviarRedefinicaoSenhaNuvem(identificador);
      if (res.sucesso) {
        setSucessoMsg(res.mensagem);
      } else {
        setErro(res.mensagem);
      }
    } finally {
      setCarregando(false);
    }
  };

  const handleReenviarVerificacao = async () => {
    setCarregando(true);
    setErro('');
    setSucessoMsg('');
    setAvisoVerificacao('');
    try {
      const res = await reenviarVerificacaoNuvem(identificador, senha);
      if (res.sucesso) {
        setSucessoMsg(res.mensagem);
        if (res.alreadyVerified) {
          setPrecisaVerificarEmail(false);
        }
      } else {
        if (res.precisaGoogleOuReset) {
          setPodeRedefinirSenha(true);
        }
        setErro(res.mensagem);
      }
    } finally {
      setCarregando(false);
    }
  };

  const idNormalizado = identificador.trim().toLowerCase();
  const isIdentificadorMaster =
    !isAcessoLojistaConvite &&
    !isPortalLojaContext &&
    (isPortalMaster ||
      isMasterCloudEmail(idNormalizado) ||
      usuariosDisponiveis.some(
        (u) =>
          u.perfil === 'SUPERADMIN' &&
          (u.email.toLowerCase() === idNormalizado || u.id.toLowerCase() === idNormalizado)
      ));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPortalMaster || isIdentificadorMaster) {
      await executarLoginMaster(true);
      return;
    }

    const idUsar = identificador.trim();
    if (!idUsar) {
      setErro('Informe seu e-mail ou nome de usuário cadastrado.');
      return;
    }
    if (!senha.trim()) {
      setErro('Informe sua senha de acesso.');
      return;
    }

    setCarregando(true);
    setErro('');
    setSucessoMsg('');

    try {
      const res = await loginUsuario(idUsar, senha);
      if (res.sucesso && res.usuario) {
        const user = res.usuario;
        setSucessoMsg(`Bem-vindo, ${user.nome || 'Lojista'}! Entrando no sistema...`);
        setTimeout(() => {
          if (onLoginSucesso) onLoginSucesso(user, res.isPrimeiroAcesso);
        }, 400);
      } else {
        setErro(res.mensagem || 'Credenciais inválidas ou não vinculadas a esta loja.');
      }
    } catch (err: any) {
      setErro(err.message || 'Erro ao processar login.');
    } finally {
      setCarregando(false);
    }
  };

  const handleLoginGoogle = async () => {
    setCarregando(true);
    setErro('');
    setSucessoMsg('');
    setPrecisaVerificarEmail(false);
    setAvisoVerificacao('');
    try {
      const res = await loginComGoogleNuvem(isPortalMaster);
      if (res.sucesso && res.usuario) {
        const user = res.usuario;
        setSucessoMsg(
          isPortalMaster
            ? 'Conta Google Master verificada! Abrindo Administração Geral...'
            : `Bem-vindo, ${user.nome}! Carregando dados da oficina em nuvem...`
        );
        setTimeout(() => {
          if (onLoginSucesso) onLoginSucesso(user, res.isPrimeiroAcesso);
        }, 400);
      } else {
        setErro(res.mensagem || 'Não foi possível entrar com sua conta Google.');
      }
    } catch (err: any) {
      setErro(err.message || 'Erro ao autenticar com o Google.');
    } finally {
      setCarregando(false);
    }
  };

  const portalRestritoLoja = !isPortalMaster && (isPortalLojaContext || isAcessoLojistaConvite);
  const modoFormularioMaster = !portalRestritoLoja && (isPortalMaster || isIdentificadorMaster);

  // Identifica a oficina exibida exclusivamente quando em portal de loja ou ativa (inclusive em novo dispositivo antes do login Google)
  const oficinaExibida = portalRestritoLoja
    ? oficinaAtiva ||
      (oficinaUrlNome
        ? { nome: oficinaUrlNome, plano: oficinaUrlPlano || 'PRO', slug: oficinaUrlSlug || '' }
        : oficinaUrlSlug
        ? { nome: 'Portal Exclusivo da Oficina', plano: 'NUVEM', slug: oficinaUrlSlug }
        : null)
    : null;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col justify-center items-center px-4 py-8 font-sans antialiased">
      <div className="w-full max-w-md space-y-6">
        {/* Marca & Logo AutoOS */}
        <div className="text-center space-y-2">
          <div
            className={`inline-flex items-center justify-center w-14 h-14 rounded-2xl shadow-xl border mb-1 ${
              isPortalMaster
                ? 'bg-gradient-to-br from-amber-500 to-amber-700 shadow-amber-950/60 border-amber-400/50'
                : 'bg-gradient-to-br from-red-600 to-red-800 shadow-red-950 border-red-500/30'
            }`}
          >
            {isPortalMaster ? (
              <Crown className="w-7 h-7 text-zinc-950" />
            ) : (
              <Wrench className="w-7 h-7 text-white" />
            )}
          </div>
          <div className="flex items-center justify-center gap-2">
            <h1 className="text-3xl font-extrabold tracking-tight text-white font-mono">
              AUTO<span className={isPortalMaster ? 'text-amber-400' : 'text-red-500'}>OS</span>
            </h1>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                isPortalMaster
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-zinc-800 text-zinc-300 border-zinc-700'
              }`}
            >
              {isPortalMaster
                ? 'Administração Geral'
                : portalRestritoLoja
                ? 'Acesso Exclusivo da Loja'
                : 'Área de Login'}
            </span>
          </div>
          <p className="text-xs text-zinc-400 max-w-sm mx-auto">
            {isPortalMaster
              ? 'Portal Master em nuvem para gestão central de lojas, usuários e assinaturas.'
              : portalRestritoLoja
              ? 'Portal em nuvem da sua oficina. Entre com seu e-mail autorizado para acessar clientes, veículos e OS de qualquer dispositivo.'
              : 'Sistema em nuvem para gestão e Ordens de Serviço automotivas.'}
          </p>
        </div>

        {/* Card do Formulário de Login */}
        <div
          className={`bg-zinc-900 rounded-2xl p-6 shadow-2xl space-y-5 border ${
            isPortalMaster ? 'border-amber-500/30' : 'border-zinc-800'
          }`}
        >
          {/* Banner de Portal Master (/admin) */}
          {isPortalMaster && (
            <div className="p-3 bg-amber-950/30 border border-amber-500/30 rounded-xl flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Crown className="w-4 h-4 text-amber-400 shrink-0" />
                <div className="truncate">
                  <span className="text-[10px] uppercase font-bold text-amber-400 block tracking-wider">
                    Link Exclusivo Master
                  </span>
                  <span className="text-xs font-bold text-white truncate block">
                    Painel da Administração Geral (/admin)
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 bg-zinc-950 text-amber-300 rounded border border-amber-500/30 shrink-0">
                SUPERADMIN
              </span>
            </div>
          )}

          {/* Banner de Loja / Oficina Exclusiva */}
          {!isPortalMaster && oficinaExibida?.nome && (
            <div className="p-3 bg-red-950/40 border border-red-800/50 rounded-xl space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Store className="w-4 h-4 text-red-400 shrink-0" />
                  <div className="truncate">
                    <span className="text-[10px] uppercase font-bold text-red-400 block tracking-wider">
                      Link Exclusivo da Loja
                    </span>
                    <span className="text-xs font-bold text-white truncate block">
                      {oficinaExibida.nome}
                    </span>
                  </div>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 bg-zinc-900 text-zinc-300 rounded border border-zinc-700 shrink-0">
                  {oficinaExibida.plano || 'PRO'}
                </span>
              </div>

              {(oficinaExibida.slug || emailVinculadoLink) && (
                <div className="pt-1.5 border-t border-red-900/40 flex flex-col gap-1 text-[11px] text-zinc-300">
                  {oficinaExibida.slug && (
                    <div className="flex items-center gap-1.5 text-zinc-400 font-mono truncate">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="truncate">/loja/{oficinaExibida.slug}</span>
                    </div>
                  )}
                  {emailVinculadoLink && (
                    <div className="text-[11px] text-amber-300/90 truncate">
                      Vínculo obrigatório: <strong className="font-mono">{emailVinculadoLink}</strong>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {avisoVerificacao && (
            <div className="p-3 bg-amber-950/50 border border-amber-600/60 rounded-xl space-y-2 text-xs text-amber-100 animate-in fade-in">
              <div className="flex items-start gap-2.5">
                <Mail className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-semibold text-amber-200">Confirmação de e-mail pendente no Firebase</p>
                  <p className="text-amber-200/90 mt-0.5 leading-relaxed">{avisoVerificacao}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pl-6">
                <button
                  type="button"
                  disabled={carregando || sincronizandoNuvem}
                  onClick={() => void handleReenviarVerificacao()}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-200 font-semibold text-[11px] transition cursor-pointer disabled:opacity-50"
                >
                  Reenviar link de verificação
                </button>
                <button
                  type="button"
                  disabled={carregando || sincronizandoNuvem}
                  onClick={() => void handleEnviarRedefinicao()}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-medium text-[11px] transition cursor-pointer disabled:opacity-50"
                >
                  Enviar link de senha
                </button>
              </div>
            </div>
          )}

          {erro && (
            <div className="p-3 bg-red-950/60 border border-red-800/80 rounded-xl flex items-start gap-2.5 text-xs text-red-200 animate-in fade-in">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="font-semibold">Acesso não autorizado</p>
                <p className="text-red-300/90 mt-0.5">{erro}</p>
              </div>
            </div>
          )}

          {sucessoMsg && (
            <div className="p-3 bg-emerald-950/60 border border-emerald-800/80 rounded-xl flex items-center gap-2.5 text-xs text-emerald-200 animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <p className="font-medium">{sucessoMsg}</p>
            </div>
          )}

          {/* CTA Principal: Acesso Automático em Nuvem via Google */}
          <div className="space-y-2.5">
            <button
              type="button"
              id="btn-login-google-nuvem"
              onClick={handleLoginGoogle}
              disabled={carregando || sincronizandoNuvem}
              className={`w-full py-3.5 px-4 font-bold text-xs sm:text-sm rounded-xl shadow-lg transition flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50 border ${
                isPortalMaster
                  ? 'bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 hover:from-amber-500 hover:to-amber-500 text-zinc-950 shadow-amber-950/40 border-amber-400'
                  : 'bg-red-600 hover:bg-red-500 active:bg-red-700 text-white shadow-red-950 border-red-500'
              }`}
            >
              {carregando || sincronizandoNuvem ? (
                <>
                  <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                  <span>Carregando dados da oficina na nuvem...</span>
                </>
              ) : (
                <>
                  <Cloud className="w-4 h-4" />
                  <span>
                    {isPortalMaster
                      ? 'Entrar na Administração Geral (Google)'
                      : portalRestritoLoja
                      ? 'Entrar na Loja na Nuvem (Google)'
                      : 'Entrar com Google (Nuvem AutoOS)'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
            <p className="text-[11px] text-zinc-400 text-center leading-relaxed">
              Todos os clientes, veículos e ordens de serviço carregam automaticamente em qualquer computador ou celular.
            </p>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setMostrarLoginLocal((prev) => !prev)}
              className="w-full py-2 text-[11px] font-semibold text-zinc-400 hover:text-zinc-200 border border-zinc-800 hover:border-zinc-700 rounded-xl bg-zinc-950/60 transition cursor-pointer"
            >
              {mostrarLoginLocal
                ? modoFormularioMaster
                  ? 'Ocultar acesso com e-mail e senha'
                  : 'Ocultar acesso offline com senha local'
                : portalRestritoLoja
                ? 'Acesso Offline / Usar E-mail e Senha Local'
                : 'Entrar com E-mail e Senha (Nuvem Master ou Offline)'}
            </button>
          </div>

          {mostrarLoginLocal && (
            <form onSubmit={handleSubmit} className="space-y-4 pt-2 border-t border-zinc-800 animate-in fade-in">
              {/* E-mail / Identificador */}
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5 flex items-center justify-between">
                  <span>E-mail do Administrador ou Usuário</span>
                  {emailVinculadoLink && (
                    <span className="text-[11px] text-emerald-400 font-normal">Vinculado ao link</span>
                  )}
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-zinc-500">
                    <Mail className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    required
                    value={identificador}
                    onChange={(e) => setIdentificador(e.target.value)}
                    placeholder={modoFormularioMaster ? 'maxagencia10@gmail.com' : 'admin@sualoja.com'}
                    className="w-full pl-9 pr-3 py-2.5 bg-zinc-950 border border-zinc-700 rounded-xl text-white text-xs sm:text-sm focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition placeholder:text-zinc-600"
                  />
                </div>
              </div>

              {/* Senha */}
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5 flex items-center justify-between">
                  <span>{modoFormularioMaster ? 'Senha de Acesso' : 'Senha Local'}</span>
                  <span className="text-[11px] text-zinc-500 font-normal">
                    {modoFormularioMaster ? 'Nuvem Firebase ou Local' : 'Apenas para acesso offline'}
                  </span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-zinc-500">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={mostrarSenha ? 'text' : 'password'}
                    required
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-9 pr-10 py-2.5 bg-zinc-950 border border-zinc-700 rounded-xl text-white text-xs sm:text-sm focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition placeholder:text-zinc-600"
                  />
                  <button
                    type="button"
                    onClick={() => setMostrarSenha(!mostrarSenha)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-zinc-500 hover:text-zinc-300 cursor-pointer"
                    title={mostrarSenha ? 'Ocultar senha' : 'Exibir senha'}
                  >
                    {mostrarSenha ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={carregando || sincronizandoNuvem}
                className={`w-full py-2.5 px-4 font-semibold text-xs rounded-xl border transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                  modoFormularioMaster
                    ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border-amber-500/40'
                    : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700'
                }`}
              >
                {carregando ? (
                  <>
                    <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                    <span>{modoFormularioMaster ? 'Autenticando Master na Nuvem...' : 'Validando acesso local...'}</span>
                  </>
                ) : modoFormularioMaster ? (
                  <>
                    <Cloud className="w-4 h-4 text-amber-400" />
                    <span>Entrar na Nuvem com E-mail e Senha</span>
                  </>
                ) : (
                  <>
                    <span>{conviteData ? 'Entrar Offline e Abrir Loja' : 'Entrar Offline com Senha'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              {modoFormularioMaster && (
                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      disabled={carregando || sincronizandoNuvem}
                      onClick={() => void executarLoginMaster(false)}
                      className="flex-1 py-2 px-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 font-semibold text-[11px] rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Crown className="w-3.5 h-3.5 text-amber-400" />
                      <span>Entrar Offline (Local)</span>
                    </button>
                    {(precisaVerificarEmail || podeRedefinirSenha || identificador.includes('@')) && (
                      <button
                        type="button"
                        disabled={carregando || sincronizandoNuvem}
                        onClick={() => void handleReenviarVerificacao()}
                        className="flex-1 py-2 px-3 bg-zinc-950 hover:bg-zinc-800 text-amber-300 hover:text-amber-200 border border-amber-500/30 font-medium text-[11px] rounded-xl transition cursor-pointer disabled:opacity-50"
                      >
                        Reenviar link de verificação
                      </button>
                    )}
                  </div>
                  {(podeRedefinirSenha || identificador.includes('@')) && (
                    <button
                      type="button"
                      disabled={carregando || sincronizandoNuvem}
                      onClick={() => void handleEnviarRedefinicao()}
                      className="w-full py-1.5 px-3 bg-zinc-950 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-zinc-800 font-medium text-[11px] rounded-xl transition cursor-pointer disabled:opacity-50"
                    >
                      Definir/redefinir senha na nuvem (e-mail)
                    </button>
                  )}
                </div>
              )}
            </form>
          )}

          {/* Dica de segurança e primeiro acesso */}
          <div className="text-[11px] text-zinc-400 bg-zinc-950/60 p-3 rounded-xl border border-zinc-800 text-center space-y-1">
            <p className="font-semibold text-zinc-300">
              {isPortalMaster
                ? 'Acesso Restrito (SUPERADMIN)'
                : portalRestritoLoja
                ? 'Acesso Exclusivo e Automático em Nuvem'
                : 'Acesso em Nuvem Multi-Dispositivos'}
            </p>
            <p className="text-zinc-500 leading-relaxed">
              {isPortalMaster
                ? 'Esta URL (/admin) é exclusiva para o Administrador Geral da plataforma. Contas de lojas individuais não possuem permissão aqui.'
                : portalRestritoLoja
                ? 'Entre com a conta Google vinculada a esta loja: todas as OS, clientes e configurações carregam e sincronizam sozinhos em qualquer dispositivo.'
                : 'Utilize sua conta Google vinculada ou acesse pelo link exclusivo enviado para a sua oficina.'}
            </p>
          </div>

          {isPortalMaster && (
            <div className="pt-2 border-t border-zinc-800 text-center">
              <button
                type="button"
                onClick={irParaLoginGeral}
                className="text-xs text-zinc-400 hover:text-zinc-200 underline underline-offset-4 transition cursor-pointer"
              >
                Ir para o login padrão das oficinas
              </button>
            </div>
          )}

          {/* Botão de Retorno ao Portal Master (apenas fora de links exclusivos de loja e fora do próprio /admin) */}
          {onIrParaAdminGeral && !portalRestritoLoja && !isPortalMaster && (
            <div className="pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={onIrParaAdminGeral}
                className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-500/10 via-amber-500/20 to-amber-500/10 hover:from-amber-500/20 hover:to-amber-500/20 border border-amber-500/30 text-amber-300 hover:text-amber-200 text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <Crown className="w-4 h-4 text-amber-400" />
                <span>Portal Master • Administração Geral Micro-SaaS</span>
              </button>
            </div>
          )}
        </div>

        {/* Rodapé Informativo */}
        <div className="text-center text-[11px] text-zinc-500 space-y-1">
          <p>AutoOS • Plataforma Multi-Lojas para Oficinas Mecânicas</p>
          <p className="text-zinc-600">Dados em nuvem com sincronização automática em tempo real</p>
        </div>
      </div>
    </div>
  );
};
