import React from 'react';
import { AlertTriangle, RefreshCw, LogOut } from 'lucide-react';
import { logOutFirebase } from '../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  declare props: ErrorBoundaryProps;
  declare state: ErrorBoundaryState;
  declare setState: (state: Partial<ErrorBoundaryState>) => void;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readableMessage = error?.message || 'Ocorreu um erro inesperado no aplicativo.';
    try {
      const parsed = JSON.parse(readableMessage);
      if (parsed && typeof parsed === 'object' && parsed.error) {
        if (String(parsed.error).toLowerCase().includes('permission')) {
          readableMessage =
            'Você não possui permissão na nuvem para acessar ou alterar este recurso. Verifique se entrou com a conta Google vinculada à loja.';
        } else {
          readableMessage = String(parsed.error);
        }
      }
    } catch {
      // mantém mensagem original
    }
    return { hasError: true, errorMessage: readableMessage };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('AutoOS ErrorBoundary capturou erro:', error, info);
  }

  handleReload = () => {
    this.setState({ hasError: false, errorMessage: '' });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  handleSignOutAndReload = async () => {
    try {
      await logOutFirebase();
    } catch {
      // ignora erro ao deslogar
    }
    if (typeof window !== 'undefined') {
      localStorage.removeItem('autoos_usuario_sessao');
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-zinc-900 border border-red-800/60 rounded-2xl p-6 shadow-2xl space-y-4 text-center">
            <div className="w-12 h-12 rounded-xl bg-red-600/20 border border-red-500/40 text-red-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-white">Algo interrompeu esta operação</h2>
            <p className="text-xs text-zinc-300 leading-relaxed">{this.state.errorMessage}</p>
            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <button
                type="button"
                onClick={this.handleReload}
                className="flex-1 py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Recarregar Sistema</span>
              </button>
              <button
                type="button"
                onClick={this.handleSignOutAndReload}
                className="flex-1 py-2.5 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <LogOut className="w-4 h-4" />
                <span>Reiniciar Sessão</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
