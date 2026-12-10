const express = require('express');
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Ensaio completo de 40 parágrafos sobre a história da computação
const historiaComputacaoEnsaio = [
  "1. A história da computação é uma fascinante jornada que abrange milênios, refletindo a busca incessante da humanidade por ferramentas para automatizar o cálculo, processar informações e expandir os limites da cognição.",
  "2. Desde os primórdios da civilização, a necessidade de contar e registrar quantidades impulsionou o desenvolvimento de instrumentos primitivos, sendo o ábaco, originado na Mesopotâmia e aperfeiçoado na China antiga, o ancestral mais remoto de todos os dispositivos computacionais.",
  "3. O ábaco permitia realizar operações aritméticas básicas com notável eficiência para a época, servindo como base conceitual para o armazenamento mecânico de valores através de posições físicas de contas em hastes.",
  "4. Durante séculos, a evolução tecnológica permaneceu estagnada em termos de dispositivos de cálculo automático, até que, no século XVII, o renascimento científico europeu deu início a uma nova era de engenharia mecânica aplicada à matemática.",
  "5. Em 1642, o matemático e filósofo francês Blaise Pascal inventou a 'Pascaline', considerada a primeira calculadora mecânica funcional da história, projetada inicialmente para auxiliar seu pai na arrecadação de impostos.",
  "6. A Pascaline utilizava um sistema engenhoso de engrenagens e rodas dentadas para efetuar somas e subtrações de forma automática, estabelecendo o princípio fundamental de propagação de vai-um (carry) entre as ordens decimais.",
  "7. Algumas décadas mais tarde, por volta de 1671, o polímata alemão Gottfried Wilhelm Leibniz expandiu significativamente a invenção de Pascal ao projetar a 'Roda Leibniz' e construir a Calculadora Escalonada.",
  "8. O engenho de Leibniz não apenas somava e subtraía, mas também era capaz de realizar multiplicações e divisões diretas por meio de um cilindro dentado com comprimentos variáveis de dentes.",
  "9. Paralelamente ao desenvolvimento de calculadoras aritméticas, o conceito de automação programável começou a tomar forma no setor têxtil com o tear de Joseph Marie Jacquard em 1801.",
  "10. O tear de Jacquard utilizava cartões perfurados de papelão para controlar automaticamente o padrão dos tecidos, criando imagens e tramas complexas sem intervenção manual contínua em cada laçada.",
  "11. Embora destinado à tecelagem, o sistema de cartões perfurados de Jacquard introduziu o conceito revolucionário de armazenamento de instruções programáveis em um meio removível, antecipando o software moderno.",
  "12. Nas primeiras décadas do século XIX, o matemático britânico Charles Babbage concebeu a 'Máquina Diferencial', um imenso engenho mecânico destinado a calcular tabelas logarítmicas e trigonométricas livres de erros humanos.",
  "13. Embora Babbage nunca tenha concluído a construção física da Máquina Diferencial devido a limitações financeiras e restrições tecnológicas da metalurgia vitoriana, seus projetos detalhados demonstraram genialidade absoluta.",
  "14. Em seguida, Babbage concebeu um projeto ainda mais ambicioso: a 'Máquina Analítica', reconhecida universalmente como o primeiro projeto conceitual de um computador digital de uso geral.",
  "15. A Máquina Analítica de Babbage possuía todas as características essenciais de uma arquitetura computacional moderna: um dispositivo de armazenamento de dados ('armazém' ou memory), uma unidade de processamento aritmético ('moinho' ou ALU) e entrada/saída baseada em cartões perfurados.",
  "16. Ada Lovelace, matemática brilhante e colaboradora de Babbage, traduziu e anotou artigos sobre a Máquina Analítica, redigindo o que hoje é considerado o primeiro algoritmo da história destinado a ser processado por uma máquina.",
  "17. Por suas contribuições pioneiras, Ada Lovelace é eternizada como a primeira programadora de computadores do mundo, compreendendo que a máquina poderia manipular símbolos além de meros números.",
  "18. No final do século XIX, o crescimento explosivo da população dos Estados Unidos tornou o censo demográfico de 1890 impraticável de ser processado manualmente dentro do prazo constitucional de dez anos.",
  "19. Para resolver esse desafio crítico, Herman Hollerith desenvolveu o sistema de tabulação por cartões perfurados elétricos, fundando a empresa que mais tarde se tornaria a gigante corporativa IBM (International Business Machines).",
  "20. A tecnologia de Hollerith reduziu o tempo de processamento do censo de sete anos para apenas algumas semanas, demonstrando o poder transformador do tratamento automatizado de dados em larga escala.",
  "21. A transição da computação mecânica e eletromecânica para a eletrônica pura ocorreu em meados do século XX, impulsionada pelas urgências tecnológicas e militares da Segunda Guerra Mundial.",
  "22. Na Alemanha, Konrad Zuse construiu o Z3 entre 1938 e 1941, o primeiro computador eletromecânico totalmente automático e programável do mundo, utilizando relés telefônicos e lógica binária.",
  "23. No Reino Unido, o matemático Alan Turing liderou a equipe em Bletchley Park que desenvolveu a 'Colossus', uma série de computadores eletrônicos valvulados projetados para decifrar as mensagens cifradas da máquina Enigma alemã.",
  "24. A Colossus acelerou drasticamente a quebra de códigos militares nazistas e marcou a transição definitiva para dispositivos eletrônicos compostos por milhares de tubos de vácuo (válvulas).",
  "25. Nos Estados Unidos, o ENIAC (Electronic Numerical Integrator and Computer), concluído em 1945 na Universidade da Pensilvânia por John Mauchly e J. Presper Eckert, chocou o mundo por sua velocidade e capacidade de processamento eletrônico.",
  "26. O ENIAC ocupava uma sala inteira, pesava cerca de 30 toneladas e continha mais de 17.000 válvulas termiônicas, consumindo imensas quantidades de energia elétrica e exigindo reconfiguração manual de cabos para cada nova tarefa.",
  "27. O grande salto conceitual para a arquitetura moderna dos computadores veio com a formulação do conceito de 'programa armazenado', articulado brilhantemente pelo matemático John von Neumann em 1945.",
  "28. A Arquitetura de Von Neumann estabeleceu que tanto os dados quanto as instruções do programa deveriam residir na mesma memória eletrônica unificada, permitindo que o computador modificasse seu próprio código e executasse tarefas em sequência lógica.",
  "29. A invenção do transistor em 1947 por John Bardeen, Walter Brattain e William Shockley nos Laboratórios Bell revolucionou a eletrônica, substituindo as volumosas e frágeis válvulas por semicondutores compactos, frios e duráveis.",
  "30. O advento do circuito integrado (chip) no final da década de 1950 por Jack Kilby e Robert Noyce permitiu integrar dezenas, e posteriormente milhares, de transistores em uma única pastilha de silício.",
  "31. A miniaturização extrema abriu caminho para a criação dos microprocessadores na década de 1970, destacando-se o Intel 4004 como a primeira unidade central de processamento (CPU) completa em um único chip.",
  "32. Simultaneamente ao avanço do hardware, a computação pessoal (PC) emergiu nos anos 1970 e 1980 com máquinas icônicas como o Altair 8800, o Apple II e o IBM PC, democratizando o acesso à tecnologia.",
  "33. O desenvolvimento de linguagens de programação de alto nível, como Fortran, Cobol, C e, posteriormente, linguagens orientadas a objetos e web, transformou a programação em uma disciplina de engenharia de software sofisticada.",
  "34. A criação da ARPANET pelo Departamento de Defesa dos EUA no final da década de 1960 plantou as sementes da rede global de computadores, estabelecendo protocolos de comunicação robustos.",
  "35. Nos anos 1990, a invenção da World Wide Web por Tim Berners-Lee no CERN transformou a internet em um fenômeno global de massa, conectando bilhões de pessoas e redefinindo a economia mundial.",
  "36. No século XXI, a expansão explosiva da computação móvel, dos smartphones e da computação em nuvem (Cloud Computing) descentralizou e periferizou o acesso aos dados em tempo real.",
  "37. A ascensão atual da Inteligência Artificial, do aprendizado de máquina (Machine Learning) e das redes neurais profundas representa o ápice da evolução computacional moderna.",
  "38. Com o horizonte promissor da computação quântica, que utiliza qubits e princípios da mecânica quântica para resolver problemas insolúveis em supercomputadores clássicos, novos paradigmas estão prestes a surgir.",
  "39. A trajetória da computação, desde o simples ábaco de contas até os sistemas cognitivos globais e quânticos, reflete a suprema engenhosidade humana na busca por expandir os horizontes da inteligência.",
  "40. Em suma, a história da computação não é apenas uma crônica de circuitos e códigos, mas sim a narrativa viva da expansão do potencial humano através da simbiose entre criatividade, ciência e tecnologia."
];

// Endpoints REST
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), message: 'Servidor rodando com sucesso!' });
});

app.get('/api/essay', (req, res) => {
  res.json({
    title: 'A História da Computação: Um Ensaio Detalhado',
    totalParagraphs: historiaComputacaoEnsaio.length,
    paragraphs: historiaComputacaoEnsaio
  });
});

app.get('/api/essay/paragraph/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id) || id < 1 || id > historiaComputacaoEnsaio.length) {
    return res.status(404).json({ error: 'Parágrafo não encontrado. Escolha um número entre 1 e 40.' });
  }
  res.json({ paragraphNumber: id, text: historiaComputacaoEnsaio[id - 1] });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Servidor rodando na porta \${PORT}`);
  });
}

module.exports = app;
