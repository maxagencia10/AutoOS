import React, { useState } from 'react';
import {
  Crown,
  Lock,
  Mail,
  Key,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  X,
  Building2,
  Users,
  Sparkles,
  Cloud,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface AdminLoginModalProps {
  aberto: boolean;
  onFechar: () => void;
  onSucesso: () => void;
}

export const AdminLoginModal: React.FC<AdminLoginModalProps> = ({
  aberto,
  onFechar,
  onSucesso,
}) => {
  const {
    loginAdminGeral,
    enviarRedefinicaoSenhaNuvem,
    reenviarVerificacaoNuvem,
    loginComGoogleNuvem,
    sincronizandoNuvem,
  } = useAuth();
  const [identificador, setIdentificador] = useState('');
  const [senha, setSenha] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [mostrarLoginEmail, setMostrarLoginEmail] = useState(true);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [sucessoMsg, setSucessoMsg] = useState('');
  const [podeRedefinirSenha, setPodeRedefinirSenha] = useState(false);
  const [precisaVerificarEmail, setPrecisaVerificarEmail] = useState(false);
  const [avisoVerificacao, setAvisoVerificacao] = useState('');

  if (!aberto) return null;

  const executarLoginEmail = async (tentarNuvem: boolean) => {
    if (!identificador.trim()) {
      setErro('Por favor, informe seu e-mail de administrador.');
      return;
    }
    if (!senha.trim()) {
      setErro('Por favor, informe sua senha.');
      return;
    }

    setCarregando(true);
    setErro('');
    setSucessoMsg('');
    setPodeRedefinirSenha(false);
    setPrecisaVerificarEmail(false);
    setAvisoVerificacao('');

    try {
      const res = await loginAdminGeral(identificador, senha, tentarNuvem);
      if (res.sucesso) {
        setSucessoMsg(
          tentarNuvem
            ? 'Autenticado na nuvem com sucesso! Abrindo Administração Geral...'
            : 'Acesso offline local concedido! Abrindo Administração Geral...'
        );
        setTimeout(() => {
          onSucesso();
          onFechar();
        }, 500);
      } else {
        setPodeRedefinirSenha(Boolean(res.podeRedefinirSenha));
        if (res.precisaVerificarEmail) {
          setPrecisaVerificarEmail(true);
          setAvisoVerificacao(res.mensagem || 'Confirme o link de verificação enviado ao seu e-mail.');
        } else {
          setErro(res.mensagem || 'Credenciais inválidas. Verifique seu e-mail e senha.');
        }
      }
    } catch (err: any) {
      setErro(err.message || 'Erro ao conectar como Administrador Geral.');
    } finally {
      setCarregando(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executarLoginEmail(true);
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

  const handleGoogleMaster = async () => {
    setCarregando(true);
    setErro('');
    setSucessoMsg('');
    setPrecisaVerificarEmail(false);
    setAvisoVerificacao('');
    try {
      const res = await loginComGoogleNuvem(true);
      if (res.sucesso) {
        setSucessoMsg('Conta Google Master autenticada! Abrindo Administração Geral...');
        setTimeout(() => {
          onSucesso();
          onFechar();
        }, 500);
      } else {
        setErro(res.mensagem || 'Esta conta Google não tem permissão Master.');
      }
    } catch (err: any) {
      setErro(err.message || 'Erro ao autenticar com o Google.');
    } finally {
      setCarregando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho com Gradiente Elegante */}
        <div className="relative bg-gradient-to-r from-zinc-950 via-zinc-900 to-amber-950/40 p-6 border-b border-zinc-800">
          <button
            onClick={onFechar}
            className="absolute top-4 right-4 p-2 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition cursor-pointer"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-amber-500 to-amber-700 flex items-center justify-center text-zinc-950 shadow-lg shadow-amber-950/50 border border-amber-400/40 shrink-0">
              <Crown className="w-6 h-6 text-zinc-950 font-bold" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  Acesso Master em Nuvem
                </span>
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight mt-0.5">
                Área do Administrador Geral
              </h2>
              <p className="text-xs text-zinc-400">
                Acesse o painel central em nuvem para gerenciar lojas, usuários e assinaturas de qualquer máquina.
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {avisoVerificacao && (
            <div className="p-3 bg-amber-950/50 border border-amber-600/60 rounded-xl space-y-2 text-xs text-amber-100">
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
            <div className="p-3 bg-red-950/60 border border-red-800/80 rounded-xl flex items-start gap-2.5 text-xs text-red-200">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="font-semibold">Atenção na Autenticação</p>
                <p className="text-red-300/90 mt-0.5 leading-relaxed">{erro}</p>
              </div>
            </div>
          )}

          {sucessoMsg && (
            <div className="p-3 bg-emerald-950/60 border border-emerald-800/80 rounded-xl flex items-center gap-2.5 text-xs text-emerald-200 animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <p className="font-medium leading-relaxed">{sucessoMsg}</p>
            </div>
          )}

          {/* CTA Principal Google Master */}
          <button
            type="button"
            onClick={handleGoogleMaster}
            disabled={carregando || sincronizandoNuvem}
            className="w-full py-3.5 px-4 bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 hover:from-amber-500 hover:to-amber-500 text-zinc-950 font-bold text-xs sm:text-sm rounded-xl shadow-lg shadow-amber-950/40 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Cloud className="w-4 h-4" />
            <span>
              {carregando || sincronizandoNuvem
                ? 'Carregando Nuvem Master...'
                : 'Entrar com Google (Administração Geral em Nuvem)'}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setMostrarLoginEmail((prev) => !prev)}
            className="w-full py-2 text-[11px] font-semibold text-zinc-300 hover:text-white border border-zinc-800 hover:border-zinc-700 rounded-xl bg-zinc-950/60 transition cursor-pointer"
          >
            {mostrarLoginEmail
              ? 'Ocultar acesso com e-mail e senha'
              : 'Entrar com E-mail e Senha (Nuvem ou Offline)'}
          </button>

          {mostrarLoginEmail && (
            <form onSubmit={handleSubmit} className="space-y-4 pt-2 border-t border-zinc-800">
              {/* Campo Identificador / E-mail */}
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5 flex items-center justify-between">
                  <span>E-mail do Administrador Geral</span>
                  <span className="text-[11px] text-zinc-500 font-normal">Ex: maxagencia10@gmail.com</span>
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
                    placeholder="maxagencia10@gmail.com"
                    className="w-full pl-9 pr-3 py-2.5 bg-zinc-950 border border-zinc-700 rounded-xl text-white text-xs sm:text-sm focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition"
                  />
                </div>
              </div>

              {/* Campo Senha */}
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5 flex items-center justify-between">
                  <span>Senha de Acesso</span>
                  <span className="text-[11px] text-zinc-500 font-normal">Nuvem Firebase ou Local</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-zinc-500">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={mostrarSenha ? 'text' : 'password'}
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    placeholder="Sua senha secreta"
                    className="w-full pl-9 pr-10 py-2.5 bg-zinc-950 border border-zinc-700 rounded-xl text-white text-xs sm:text-sm focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition"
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
                className="w-full py-2.5 px-4 bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 font-bold text-xs rounded-xl transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Cloud className="w-4 h-4 text-amber-400" />
                <span>{carregando ? 'Autenticando na Nuvem...' : 'Entrar na Nuvem com E-mail e Senha'}</span>
              </button>

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={carregando || sincronizandoNuvem}
                  onClick={() => void executarLoginEmail(false)}
                  className="flex-1 py-2 px-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 font-semibold text-[11px] rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Crown className="w-3.5 h-3.5 text-amber-400" />
                  <span>Entrar apenas Offline (Local)</span>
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
            </form>
          )}

          <div className="text-[11px] text-zinc-400 text-center bg-zinc-950/40 p-2.5 rounded-lg border border-zinc-800/60">
            Acesso restrito a contas com perfil <strong>SUPERADMIN</strong> (Administrador Geral da Plataforma).
          </div>
        </div>
      </div>
    </div>
  );
};
