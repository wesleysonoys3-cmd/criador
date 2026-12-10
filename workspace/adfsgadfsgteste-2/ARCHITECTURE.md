# Arquitetura e Plano - Site de Padaria ("Panificadora Sabor & Arte")

Este documento define a arquitetura técnica e o plano de desenvolvimento para o site institucional e interivo da padaria artesanal.

## 1. Visão Geral do Projeto
- **Nome:** Panificadora Sabor & Arte
- **Objetivo:** Criar um site moderno, responsivo e acolhedor para uma padaria artesanal, exibindo produtos frescos, cardápio de cafés e pães, história da padaria, depoimentos de clientes e um sistema de encomendas / contato online.
- **Tipo de Projeto:** Web App Frontend (Vite + React / HTML5 + Tailwind CSS) otimizado para o Preview Inteligente do TiAgente.

## 2. Estrutura de Arquivos Planejada
- `index.html`: Página principal com estrutura HTML5 semântica e Tailwind CSS CDN para estilização rápida e responsiva.
- `src/main.jsx` / `src/App.jsx`: Componentes interativos (se for usado React) ou script principal em `index.html` com interatividade completa em Vanilla JS (carrinho de encomendas simulado, modal de produtos, formulário de contato).
- `package.json`: Configuração de dependências para build e execução via Vite.

## 3. Seções do Site
1. **Cabeçalho (Navbar):** Logotipo, navegação rápida (Início, Cardápio, Sobre Nós, Depoimentos, Contato) e botão de Encomendar.
2. **Hero Section:** Banner principal com chamada acolhedora, botão de destaque para ver o cardápio.
3. **Destaques / Produtos Principais:** Pães artesanais fermentados naturalmente, bolos caseiros, tortas finas, cafés especiais.
4. **Cardápio Completo Interativo:** Filtros por categoria (Pães, Doces, Salgados, Cafés) com preços e descrições.
5. **Sobre a Padaria:** História dos padeiros tradicionais, ingredientes frescos e fermentação natural (Levain).
6. **Depoimentos de Clientes:** Avaliações reais e carrossel/grade de satisfação.
7. **Formulário de Encomenda / Contato:** Pedidos rápidos para retirada na loja ou entrega.
8. **Rodapé:** Horário de funcionamento, endereço, redes sociais e direitos reservados.

## 4. Tecnologias Utilizadas
- HTML5, CSS3, Tailwind CSS (via CDN para carregamento instantâneo)
- JavaScript ES6+ (interatividade de carrinho, filtros e modais)
- Ícones via FontAwesome / Lucide
- Vite para empacotamento e servidor de desenvolvimento
