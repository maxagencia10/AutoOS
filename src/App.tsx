import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { Navbar } from './components/Navbar';
import { Dashboard } from './components/Dashboard';
import { OrdensServicoView } from './components/OrdensServicoView';
import { ClientesView } from './components/ClientesView';
import { VeiculosView } from './components/VeiculosView';
import { ConfiguracoesView } from './components/ConfiguracoesView';
import { UsuariosView } from './components/UsuariosView';
import { BackupView } from './components/BackupView';
import { AtualizacoesView } from './components/AtualizacoesView';
import { SaasEmpresasView } from './components/SaasEmpresasView';
import { AdminGeralView } from './components/AdminGeralView';
import { AdminLoginModal } from './components/AdminLoginModal';
import { LoginView } from './components/LoginView';
import { ModalCadastroAdminLoja } from './components/ModalCadastroAdminLoja';
import { NovaOrdemServicoModal } from './components/NovaOrdemServicoModal';
import { VisualizacaoOSModal } from './components/VisualizacaoOSModal';
import { InstalacaoWizard } from './components/InstalacaoWizard';
import { GuiaPassoAPasso } from './components/GuiaPassoAPasso';
import { Cliente, Veiculo, OrdemServico } from './types';
import { isRotaPortalMaster } from './utils/conviteSaaS';
import { ErrorBoundary } from './components/ErrorBoundary';

function MainApp() {
  const {
    isInstalado,
    isAutenticado,
    isSuperAdmin,
    isAdmin,
    isPortalLoja,
    isPortalMaster,
    carregando,
    cloudSyncAtivo,
    sincronizandoNuvem,
    sincronizarNuvemAgora,
    recarregarUsuarios,
    modalCadastroAdminLojaAberto,
    setModalCadastroAdminLojaAberto,
  } = useAuth();
  const [currentTab, setCurrentTab] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      if (isRotaPortalMaster()) {
        return 'admin_geral';
      }
      const savedTab = sessionStorage.getItem('autoos_current_tab');
      if (savedTab && savedTab !== 'admin_geral' && savedTab !== 'empresas' && savedTab !== 'atualizacoes') {
        return savedTab;
      }
    }
    return 'dashboard';
  });

  // Ao acessar via rota exclusiva do Portal Master (/admin) já autenticado como SUPERADMIN, abre direto o painel Master
  React.useEffect(() => {
    if (isAutenticado && isSuperAdmin && isPortalMaster && currentTab !== 'admin_geral') {
      setCurrentTab('admin_geral');
    }
  }, [isAutenticado, isSuperAdmin, isPortalMaster]);

  // Guardião de Rota: bloqueia telas SaaS para não-SUPERADMIN e telas administrativas da loja para mecânicos
  React.useEffect(() => {
    if (!isSuperAdmin && (currentTab === 'admin_geral' || currentTab === 'empresas' || currentTab === 'atualizacoes')) {
      handleSelectTab('dashboard');
      return;
    }
    if (!isAdmin && (currentTab === 'usuarios' || currentTab === 'backup')) {
      handleSelectTab('dashboard');
    }
  }, [isSuperAdmin, isAdmin, currentTab]);

  const handleSelectTab = (tab: string) => {
    // Se não for SuperAdmin, nunca permite acessar abas restritas de SaaS
    if (!isSuperAdmin && (tab === 'admin_geral' || tab === 'empresas' || tab === 'atualizacoes')) {
      setCurrentTab('dashboard');
      try {
        sessionStorage.setItem('autoos_current_tab', 'dashboard');
      } catch {}
      return;
    }
    if (!isAdmin && (tab === 'usuarios' || tab === 'backup')) {
      setCurrentTab('dashboard');
      try {
        sessionStorage.setItem('autoos_current_tab', 'dashboard');
      } catch {}
      return;
    }
    setCurrentTab(tab);
    try {
      sessionStorage.setItem('autoos_current_tab', tab);
    } catch {}
  };

  // Controle de Modais
  const [novaOSAberta, setNovaOSAberta] = useState(false);
  const [osParaEditar, setOsParaEditar] = useState<OrdemServico | null>(null);
  const [osParaVisualizar, setOsParaVisualizar] = useState<OrdemServico | null>(null);
  const [clientePreselecionado, setClientePreselecionado] = useState<Cliente | null>(null);
  const [veiculoPreselecionado, setVeiculoPreselecionado] = useState<Veiculo | null>(null);

  // Registro direcionado pela Busca Global no Navbar
  const [clienteParaAbrir, setClienteParaAbrir] = useState<Cliente | null>(null);
  const [veiculoParaAbrir, setVeiculoParaAbrir] = useState<Veiculo | null>(null);

  // Tour com Apontador Interativo (1. Cliente -> 2. Veículo -> 3. OS)
  const [tourAberto, setTourAberto] = useState<boolean>(false);
  const [etapaTour, setEtapaTour] = useState<number>(1);

  // Modal de Login do Administrador Geral (Master SaaS)
  const [adminLoginModalAberto, setAdminLoginModalAberto] = useState(false);
  const [erroNuvemBanner, setErroNuvemBanner] = useState<string | null>(null);

  const abrirTour = (etapaInicial: number = 1) => {
    const etapa = etapaInicial > 0 ? etapaInicial : 1;
    setEtapaTour(etapa);
    setTourAberto(true);
    // Vai diretamente para o primeiro (cliente), depois veículo, depois OS
    if (etapa === 1) {
      handleSelectTab('clientes');
    } else if (etapa === 2) {
      handleSelectTab('veiculos');
    } else if (etapa === 3) {
      handleSelectTab('os');
    }
  };

  const handleNavegarParaCliente = (cliente: Cliente) => {
    setClienteParaAbrir(cliente);
    handleSelectTab('clientes');
  };

  const handleNavegarParaVeiculo = (veiculo: Veiculo) => {
    setVeiculoParaAbrir(veiculo);
    handleSelectTab('veiculos');
  };

  if (carregando) {
    return (
      <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center text-zinc-400 gap-3">
        <div className="w-8 h-8 border-2 border-red-500 border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-mono tracking-wide text-zinc-500">Carregando AutoOS e sincronizando nuvem...</span>
      </div>
    );
  }

  // Se o sistema ainda não foi instalado ou foi zerado para nova instalação,
  // apresenta o assistente de instalação (exceto se o usuário abriu um portal exclusivo de loja)
  if (!isInstalado && !isPortalLoja) {
    return <InstalacaoWizard onInstalacaoConcluida={() => recarregarUsuarios()} />;
  }

  // Se o sistema já está instalado mas nenhum usuário está logado,
  // redireciona para a tela de Login com opção de acesso direto à Administração Geral
  if (!isAutenticado) {
    return (
      <>
        <LoginView
          onLoginSucesso={(usuario, isPrimeiroAcesso) => {
            if (usuario.perfil === 'SUPERADMIN') {
              handleSelectTab('admin_geral');
            } else {
              handleSelectTab('dashboard');
              const jaConcluiu =
                usuario.oficina_id &&
                typeof window !== 'undefined' &&
                localStorage.getItem(`autoos_cadastro_loja_concluido_${usuario.oficina_id}`) === '1';
              if (usuario.perfil === 'ADMINISTRADOR' && (isPrimeiroAcesso || !jaConcluiu)) {
                setModalCadastroAdminLojaAberto(true);
              }
            }
          }}
          onIrParaAdminGeral={() => setAdminLoginModalAberto(true)}
        />
        <AdminLoginModal
          aberto={adminLoginModalAberto}
          onFechar={() => setAdminLoginModalAberto(false)}
          onSucesso={() => {
            handleSelectTab('admin_geral');
            setAdminLoginModalAberto(false);
          }}
        />
        <ModalCadastroAdminLoja
          aberto={modalCadastroAdminLojaAberto}
          onFechar={() => setModalCadastroAdminLojaAberto(false)}
          onConcluido={() => handleSelectTab('dashboard')}
        />
      </>
    );
  }

  const abrirNovaOS = (cli?: Cliente | null, veic?: Veiculo | null) => {
    setOsParaEditar(null);
    setClientePreselecionado(cli || null);
    setVeiculoPreselecionado(veic || null);
    setNovaOSAberta(true);
  };

  const abrirEditarOS = (os: OrdemServico) => {
    setOsParaVisualizar(null);
    setOsParaEditar(os);
    setNovaOSAberta(true);
  };

  const abrirVisualizarOS = (os: OrdemServico) => {
    setOsParaVisualizar(os);
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col font-sans antialiased selection:bg-red-600 selection:text-white">
      {/* Barra de Navegação */}
      <Navbar
        currentTab={currentTab}
        onSelectTab={handleSelectTab}
        onNovaOS={() => abrirNovaOS()}
        onAbrirTour={() => abrirTour(1)}
        onSelectCliente={handleNavegarParaCliente}
        onSelectVeiculo={handleNavegarParaVeiculo}
        onAbrirLoginAdmin={() => setAdminLoginModalAberto(true)}
      />

      {/* Aviso discreto apenas se o acesso foi feito em modo local sem nuvem */}
      {!cloudSyncAtivo && (
        <div className="bg-amber-950/50 border-b border-amber-500/30 px-4 py-2 no-print">
          <div className="max-w-7xl mx-auto flex flex-col gap-1.5">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-amber-200">
              <span>
                <strong>Modo Offline Local:</strong> conecte na nuvem para manter os dados sincronizados em qualquer dispositivo.
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => setAdminLoginModalAberto(true)}
                    className="px-3 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 border border-amber-500/40 font-semibold text-[11px] transition cursor-pointer"
                  >
                    Nuvem (E-mail/Senha)
                  </button>
                )}
                <button
                  type="button"
                  disabled={sincronizandoNuvem}
                  onClick={async () => {
                    setErroNuvemBanner(null);
                    const res = await sincronizarNuvemAgora();
                    if (!res.sucesso) {
                      setErroNuvemBanner(res.mensagem);
                    }
                  }}
                  className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-[11px] transition shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {sincronizandoNuvem ? 'Conectando...' : 'Conectar Nuvem Google'}
                </button>
              </div>
            </div>
            {erroNuvemBanner && (
              <p className="text-[11px] text-red-300 bg-red-950/60 border border-red-800/70 rounded-lg px-2.5 py-1.5">
                {erroNuvemBanner}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Conteúdo Principal */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {currentTab === 'dashboard' && (
          <Dashboard
            onNovaOS={() => abrirNovaOS()}
            onNovoCliente={() => handleSelectTab('clientes')}
            onNovoVeiculo={() => handleSelectTab('veiculos')}
            onVerTodasOS={() => handleSelectTab('os')}
            onVisualizarOS={abrirVisualizarOS}
            onAbrirTour={abrirTour}
            onConfiguracoes={() => handleSelectTab('configuracoes')}
            onIrParaAtualizacoes={() => handleSelectTab('atualizacoes')}
          />
        )}

        {currentTab === 'admin_geral' && isSuperAdmin && (
          <AdminGeralView onVoltarParaOficina={() => handleSelectTab('dashboard')} />
        )}

        {currentTab === 'os' && (
          <OrdensServicoView
            onNovaOS={() => abrirNovaOS()}
            onVisualizarOS={abrirVisualizarOS}
            onEditarOS={abrirEditarOS}
            onVoltar={() => handleSelectTab('dashboard')}
          />
        )}

        {currentTab === 'clientes' && (
          <ClientesView
            onVisualizarOS={abrirVisualizarOS}
            onNovaOSParaCliente={(cliente) => abrirNovaOS(cliente, null)}
            onAbrirTour={abrirTour}
            clienteInicial={clienteParaAbrir}
            onLimparClienteInicial={() => setClienteParaAbrir(null)}
            onVoltar={() => handleSelectTab('dashboard')}
          />
        )}

        {currentTab === 'veiculos' && (
          <VeiculosView
            onVisualizarOS={abrirVisualizarOS}
            onNovaOSParaVeiculo={(veiculo) => abrirNovaOS(null, veiculo)}
            onAbrirTour={abrirTour}
            veiculoInicial={veiculoParaAbrir}
            onLimparVeiculoInicial={() => setVeiculoParaAbrir(null)}
            onVoltar={() => handleSelectTab('dashboard')}
          />
        )}

        {currentTab === 'configuracoes' && (
          <ConfiguracoesView
            onIrParaAtualizacoes={() => handleSelectTab('atualizacoes')}
            onVoltar={() => handleSelectTab('dashboard')}
          />
        )}

        {currentTab === 'empresas' && isSuperAdmin && (
          <SaasEmpresasView />
        )}

        {currentTab === 'usuarios' && isAdmin && (
          <UsuariosView onVoltar={() => handleSelectTab('dashboard')} />
        )}

        {currentTab === 'backup' && isAdmin && (
          <BackupView onVoltar={() => handleSelectTab('dashboard')} />
        )}

        {currentTab === 'atualizacoes' && isSuperAdmin && (
          <AtualizacoesView onVoltar={() => handleSelectTab('dashboard')} />
        )}
      </main>

      {/* Modal de Abertura / Edição de Ordem de Serviço */}
      {novaOSAberta && (
        <NovaOrdemServicoModal
          osParaEditar={osParaEditar}
          clientePreselecionado={clientePreselecionado}
          veiculoPreselecionado={veiculoPreselecionado}
          onClose={() => {
            setNovaOSAberta(false);
            setOsParaEditar(null);
            setClientePreselecionado(null);
            setVeiculoPreselecionado(null);
          }}
          onSuccess={(osSalva) => {
            setNovaOSAberta(false);
            setOsParaEditar(null);
            setClientePreselecionado(null);
            setVeiculoPreselecionado(null);
            // Imediatamente abre para visualização e impressão da OS gerada
            abrirVisualizarOS(osSalva);
          }}
        />
      )}

      {/* Modal de Visualização Completa da OS (A4 / Impressão / WhatsApp) */}
      {osParaVisualizar && (
        <VisualizacaoOSModal
          os={osParaVisualizar}
          onClose={() => setOsParaVisualizar(null)}
          onEditar={(os) => {
            abrirEditarOS(os);
          }}
          onOSAtualizada={(osAtualizada) => {
            setOsParaVisualizar(osAtualizada);
          }}
        />
      )}

      {/* Tour Guiado Passo a Passo (1. Cliente -> 2. Veículo -> 3. OS) */}
      <GuiaPassoAPasso
        isOpen={tourAberto}
        onClose={() => {
          setTourAberto(false);
          try {
            localStorage.setItem('autoos_tour_visto', 'true');
          } catch {
            // storage indisponível
          }
        }}
        currentTab={currentTab}
        onSelectTab={setCurrentTab}
        onAbrirNovaOS={() => abrirNovaOS()}
        etapaInicial={etapaTour}
      />

      {/* Modal de Acesso e Login do Administrador Geral */}
      <AdminLoginModal
        aberto={adminLoginModalAberto}
        onFechar={() => setAdminLoginModalAberto(false)}
        onSucesso={() => {
          handleSelectTab('admin_geral');
          setAdminLoginModalAberto(false);
        }}
      />

      {/* Modal de Cadastro do Usuário Administrador da Loja */}
      <ModalCadastroAdminLoja
        aberto={modalCadastroAdminLojaAberto}
        onFechar={() => setModalCadastroAdminLojaAberto(false)}
        onConcluido={() => handleSelectTab('dashboard')}
      />

      {/* Rodapé do Sistema */}
      <footer className="border-t border-zinc-900 py-4 text-center text-xs text-zinc-400 no-print mt-auto">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row justify-between items-center gap-2">
          <span>AutoOS • Sistema Profissional de Ordem de Serviço para Oficinas Mecânicas</span>
          <span className="text-zinc-400 text-[11px]">Todos os direitos reservados</span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <MainApp />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
