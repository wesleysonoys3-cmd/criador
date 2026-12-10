import './style.css'

const sectionsData = [
  {
    id: 1,
    title: "1. Introdução à Arquitetura de Software",
    subtitle: "Definição, escopo e a importância estrutural nos sistemas modernos.",
    content: "A arquitetura de software compreende as estruturas fundamentais de um sistema de software, a disciplina de criá-las e documentá-las. Essas estruturas são necessárias para racionar sobre o sistema. Cada estrutura compõe elementos de software, suas relações externas e propriedades de ambos. A escolha arquitetural inicial molda a capacidade de manutenção, escalabilidade e resiliência da aplicação."
  },
  {
    id: 2,
    title: "2. Princípios SOLID e Design Patterns",
    subtitle: "As fundações da orientação a objetos e padrões de projeto reutilizáveis.",
    content: "Os princípios SOLID (Single Responsibility, Open/Closed, Liskov Substitution, Interface Segregation, Dependency Inversion) orientam o design de código limpo e desacoplado. Combinados com Design Patterns (Creational, Structural e Behavioral como Singleton, Factory, Strategy e Observer), fornecem soluções comprovadas para problemas recorrentes de engenharia de software."
  },
  {
    id: 3,
    title: "3. Estilos e Padrões Arquiteturais",
    subtitle: "Monolitos, Microsserviços, Arquitetura Orientada a Eventos (EDA) e Serverless.",
    content: "A escolha do padrão arquitetural define como os componentes interagem. Enquanto Monolitos oferecem simplicidade inicial, Microsserviços garantem isolamento e escalabilidade independente. Sistemas EDA (Event-Driven Architecture) maximizam o desacoplamento temporal e espacial através de brokers como Kafka ou RabbitMQ, e Serverless reduz custos operacionais de infraestrutura."
  },
  {
    id: 4,
    title: "4. Arquitetura Limpa (Clean Architecture) e Hexagonal",
    subtitle: "Desacoplamento de domínio, portas, adaptadores e inversão de dependência.",
    content: "Proposta por Robert C. Martin (Uncle Bob) e Alistair Cockburn (Hexagonal/Ports & Adapters), estas arquiteturas colocam as regras de negócio no centro absoluto do sistema. Frameworks, bases de dados e interfaces de usuário são tratados como meros detalhes externos conectáveis através de interfaces bem definidas."
  },
  {
    id: 5,
    title: "5. Escalabilidade, Alta Disponibilidade e Confiabilidade",
    subtitle: "Estratégias de balanceamento de carga, replicação, sharding e tolerância a falhas.",
    content: "Sistemas robustos exigem planejamento para crescimento horizontal e vertical. Conceitos como Load Balancing (Nginx, HAProxy), Database Sharding, Caching distribuído (Redis/Memcached), Circuit Breakers e estratégias de Retry/Backoff garantem que o sistema suporte picos de tráfego sem degradação severa."
  },
  {
    id: 6,
    title: "6. Segurança em Arquitetura de Software",
    subtitle: "Defesa em profundidade, OAuth2/JWT, criptografia e mitigação de vulnerabilidades.",
    content: "A segurança deve ser projetada desde o primeiro dia (Security by Design). Abrange autenticação robusta (OAuth2, OIDC, JWT), criptografia em trânsito (TLS 1.3) e em repouso (AES-256), proteção contra OWASP Top 10 (SQL Injection, XSS, CSRF) e auditoria contínua de dependências."
  },
  {
    id: 7,
    title: "7. DevOps, CI/CD e Infraestrutura como Código (IaC)",
    subtitle: "Automação de entregas, containers Docker, Kubernetes e pipelines eficientes.",
    content: "A agilidade arquitetural depende de automação. Containers (Docker) garantem paridade entre ambientes de desenvolvimento e produção. Orquestradores (Kubernetes) gerenciam ciclo de vida, auto-scaling e health checks. Pipelines de CI/CD automatizam testes, linting e deploy contínuo."
  },
  {
    id: 8,
    title: "8. Observabilidade, Logging e Monitoramento",
    subtitle: "Métricas (Prometheus/Grafana), logs estruturados e rastreamento distribuído (Tracing).",
    content: "Em sistemas distribuídos, 'se você não pode medir, não pode gerenciar'. A observabilidade baseia-se nos Três Pilares: Métricas, Logs e Traces (OpenTelemetry, Jaeger). Ferramentas de APM detectam gargalos de performance e anomalias antes que afetem os usuários finais."
  },
  {
    id: 9,
    title: "9. Governança, Documentação e ADRs",
    subtitle: "Arquitetura como código, C4 Model e Registro de Decisões Arquiteturais (ADRs).",
    content: "Documentar arquitetura vai muito além de diagramas estáticos. O C4 Model (Context, Containers, Component, Code) padroniza a visualização em níveis. As ADRs (Architectural Decision Records) registram o contexto, consequências e motivações por trás de escolhas técnicas cruciais na vida útil do software."
  },
  {
    id: 10,
    title: "10. Tendências Futuras e IA na Arquitetura",
    subtitle: "Arquiteturas orientadas a IA, LLMs na engenharia e computação de borda (Edge Computing).",
    content: "O ecossistema evolui para arquiteturas híbridas e inteligentes. A integração de modelos de linguagem (LLMs) em pipelines de microsserviços, Edge Computing para latência zero e computação quântica no horizonte exigem que arquitetos mantenham mentalidade adaptativa e foco contínuo em valor de negócio."
  }
];

document.querySelector('#app').innerHTML = `
  <div class="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
    <!-- Header -->
    <header class="border-b border-slate-800 bg-slate-950/80 backdrop-blur sticky top-0 z-50">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        <div class="flex items-center space-x-3">
          <div class="w-10 h-10 rounded-xl bg-gradient-to-tr from-cyan-500 to-indigo-600 flex items-center justify-center font-bold text-white shadow-lg shadow-cyan-500/20">
            AS
          </div>
          <div>
            <h1 class="font-bold text-lg tracking-tight gradient-text">Guia de Arquitetura</h1>
            <p class="text-xs text-slate-400">Padrões e Práticas Sênior</p>
          </div>
        </div>
        <div class="flex items-center space-x-4">
          <input 
            type="text" 
            id="searchInput" 
            placeholder="Pesquisar seções..." 
            class="bg-slate-900 border border-slate-800 text-sm rounded-lg px-3 py-1.5 focus:outline-none focus:border-cyan-500 text-slate-200 placeholder-slate-500 w-48 sm:w-64"
          />
          <button id="themeToggle" class="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 transition text-cyan-400">
            ⚡ Tema Pro
          </button>
        </div>
      </div>
    </header>

    <!-- Hero Section -->
    <section class="py-16 px-4 sm:px-6 lg:px-8 text-center bg-gradient-to-b from-slate-900/50 to-slate-950 border-b border-slate-900">
      <div class="max-w-3xl mx-auto">
        <span class="inline-block py-1 px-3 rounded-full bg-cyan-500/10 text-cyan-400 text-xs font-semibold mb-4 border border-cyan-500/20">
          Documentação Oficial &bull; 10 Seções Essenciais
        </span>
        <h2 class="text-4xl sm:text-5xl font-extrabold tracking-tight mb-6">
          Domine a <span class="gradient-text">Arquitetura de Software</span>
        </h2>
        <p class="text-slate-400 text-base sm:text-lg mb-8 leading-relaxed">
          Um guia técnico completo cobrindo desde os princípios fundamentais até microsserviços, escalabilidade, segurança e tendências com inteligência artificial.
        </p>
        <div class="flex justify-center gap-4">
          <a href="#section-1" class="px-6 py-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold transition shadow-lg shadow-cyan-500/25">
            Começar Leitura
          </a>
          <a href="#feedbackSection" class="px-6 py-3 rounded-xl bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-200 font-semibold transition">
            Enviar Feedback
          </a>
        </div>
      </div>
    </section>

    <!-- Main Content & Navigation -->
    <main class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 lg:grid-cols-4 gap-8 flex-1 w-full">
      <!-- Sidebar Navigation -->
      <aside class="lg:col-span-1 hidden lg:block">
        <div class="sticky top-24 glass-card rounded-2xl p-4 shadow-xl">
          <h3 class="font-semibold text-sm text-slate-300 uppercase tracking-wider mb-4 px-2">Índice do Guia</h3>
          <nav id="sidebarNav" class="space-y-1 text-sm">
            ${sectionsData.map(s => `
              <a href="#section-${s.id}" class="block px-3 py-2 rounded-lg text-slate-400 hover:text-cyan-400 hover:bg-slate-900/60 transition truncate">
                ${s.title}
              </a>
            `).join('')}
          </nav>
        </div>
      </aside>

      <!-- Sections Container -->
      <div class="lg:col-span-3 space-y-12" id="sectionsContainer">
        ${sectionsData.map(s => `
          <article id="section-${s.id}" class="glass-card rounded-2xl p-6 sm:p-8 shadow-xl border border-slate-800/80 scroll-mt-24 transition hover:border-cyan-500/40">
            <div class="flex items-center justify-between mb-4">
              <span class="text-xs font-mono font-semibold px-2.5 py-1 rounded-md bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                Seção 0${s.id} / 10
              </span>
              <button class="text-slate-500 hover:text-cyan-400 text-xs font-medium transition bookmark-btn" data-id="${s.id}">
                📌 Salvar nota
              </button>
            </div>
            <h3 class="text-2xl font-bold text-slate-100 mb-2">${s.title}</h3>
            <p class="text-cyan-400/90 text-sm font-medium mb-4">${s.subtitle}</p>
            <p class="text-slate-300 leading-relaxed text-base">${s.content}</p>
            
            <div class="mt-6 pt-4 border-t border-slate-800/60 flex items-center justify-between text-xs text-slate-500">
              <span>Leitura estimada: 3 min</span>
              <a href="#app" class="hover:text-cyan-400 transition">&uarr; Voltar ao topo</a>
            </div>
          </article>
        `).join('')}

        <!-- Interactive Feedback Form Section -->
        <section id="feedbackSection" class="glass-card rounded-2xl p-6 sm:p-8 shadow-xl border border-slate-800/80 scroll-mt-24">
          <h3 class="text-2xl font-bold text-slate-100 mb-2">Avalie este Guia</h3>
          <p class="text-slate-400 text-sm mb-6">Sua opinião é fundamental para melhorarmos continuamente este conteúdo arquitetural.</p>
          
          <form id="feedbackForm" class="space-y-4">
            <div>
              <label class="block text-sm font-medium text-slate-300 mb-1">Seu Nome</label>
              <input type="text" id="fbName" required placeholder="Ex: Arquiteto Sênior" class="w-full bg-slate-900 border border-slate-800 rounded-lg px-4 py-2.5 text-slate-200 focus:outline-none focus:border-cyan-500 text-sm" />
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-300 mb-1">Seu Email</label>
              <input type="email" id="fbEmail" required placeholder="exemplo@empresa.com" class="w-full bg-slate-900 border border-slate-800 rounded-lg px-4 py-2.5 text-slate-200 focus:outline-none focus:border-cyan-500 text-sm" />
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-300 mb-1">Comentário ou Sugestão</label>
              <textarea id="fbMessage" rows="4" required placeholder="O que achou das seções de Clean Architecture e Microsserviços?" class="w-full bg-slate-900 border border-slate-800 rounded-lg px-4 py-2.5 text-slate-200 focus:outline-none focus:border-cyan-500 text-sm"></textarea>
            </div>
            <button type="submit" class="w-full py-3 px-6 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 text-slate-950 font-bold hover:opacity-90 transition shadow-lg shadow-cyan-500/20">
              Enviar Feedback de Arquitetura
            </button>
          </form>
          <div id="feedbackSuccess" class="hidden mt-4 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-sm text-center font-medium">
            ✨ Obrigado! Seu feedback foi enviado com sucesso.
          </div>
        </section>
      </div>
    </main>

    <!-- Footer -->
    <footer class="border-t border-slate-900 bg-slate-950 py-8 px-4 text-center text-xs text-slate-500">
      <p>&copy; 2025 Guia Definitivo de Arquitetura de Software. Desenvolvido com Vite e TiAgente Sênior.</p>
    </footer>
  </div>
`;

// Interactivity
document.getElementById('searchInput').addEventListener('input', (e) => {
  const term = e.target.value.toLowerCase();
  const articles = document.querySelectorAll('#sectionsContainer article');
  articles.forEach(article => {
    const text = article.textContent.toLowerCase();
    article.style.display = text.includes(term) ? 'block' : 'none';
  });
});

let isDarkMode = true;
document.getElementById('themeToggle').addEventListener('click', () => {
  isDarkMode = !isDarkMode;
  const htmlEl = document.documentElement;
  const btn = document.getElementById('themeToggle');
  if (isDarkMode) {
    htmlEl.classList.add('dark');
    htmlEl.style.backgroundColor = '#020617';
    btn.textContent = '⚡ Tema Pro';
  } else {
    htmlEl.classList.remove('dark');
    htmlEl.style.backgroundColor = '#f8fafc';
    btn.textContent = '🌙 Modo Escuro';
  }
});

document.querySelectorAll('.bookmark-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const id = btn.getAttribute('data-id');
    const isSaved = btn.classList.toggle('text-cyan-400');
    btn.textContent = isSaved ? '📌 Salvo!' : '📌 Salvar nota';
  });
});

document.getElementById('feedbackForm').addEventListener('submit', (e) => {
  e.preventDefault();
  document.getElementById('feedbackForm').reset();
  const successDiv = document.getElementById('feedbackSuccess');
  successDiv.classList.remove('hidden');
  setTimeout(() => {
    successDiv.classList.add('hidden');
  }, 5000);
});
