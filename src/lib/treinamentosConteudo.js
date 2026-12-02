// Conteúdo dos treinamentos e apostilas (base NBR 5410 e noções de fotovoltaico).
// Material de apoio didático; não substitui a leitura integral das normas vigentes.

export const MODULOS = [
  {
    id: "condutores",
    titulo: "Seções mínimas de condutores",
    resumo: "Seções mínimas de cobre exigidas pela NBR 5410 para circuitos de iluminação e força.",
    aulas: [
      {
        titulo: "Por que existe uma seção mínima",
        texto:
          "A NBR 5410 define seções mínimas de condutores para garantir resistência mecânica e segurança, independentemente da corrente calculada. Mesmo que um circuito tenha carga muito baixa, o condutor não pode ter seção inferior à mínima normativa.",
      },
      {
        titulo: "Iluminação e tomadas",
        texto:
          "Para condutores de cobre em instalações fixas com cabos isolados: circuitos de iluminação exigem seção mínima de 1,5 mm²; circuitos de força, que incluem as tomadas, exigem seção mínima de 2,5 mm².",
      },
      {
        titulo: "Critérios de dimensionamento",
        texto:
          "A seção final é a maior entre as obtidas pelos critérios: seção mínima, capacidade de condução de corrente (com fatores de correção de temperatura e agrupamento), queda de tensão, proteção contra sobrecarga e proteção contra curto-circuito.",
      },
    ],
    questoes: [
      {
        pergunta: "Qual a seção mínima de condutor de cobre para circuitos de iluminação segundo a NBR 5410?",
        opcoes: ["0,75 mm²", "1,0 mm²", "1,5 mm²", "2,5 mm²"],
        correta: 2,
        explicacao: "A NBR 5410 fixa 1,5 mm² como seção mínima de cobre para circuitos de iluminação.",
      },
      {
        pergunta: "Qual a seção mínima de condutor de cobre para circuitos de tomadas (força)?",
        opcoes: ["1,5 mm²", "2,5 mm²", "4 mm²", "6 mm²"],
        correta: 1,
        explicacao: "Circuitos de força, incluindo tomadas, exigem no mínimo 2,5 mm² em cobre.",
      },
      {
        pergunta: "Um circuito de tomadas tem corrente de projeto muito baixa. O condutor pode ter 1,5 mm²?",
        opcoes: [
          "Sim, se a corrente permitir",
          "Não, a seção mínima de 2,5 mm² deve ser respeitada",
          "Sim, desde que haja DR",
          "Sim, se o circuito for curto",
        ],
        correta: 1,
        explicacao: "A seção mínima normativa vale independentemente da corrente calculada.",
      },
      {
        pergunta: "Qual destes NÃO é um critério de dimensionamento de condutores?",
        opcoes: ["Queda de tensão", "Capacidade de condução de corrente", "Cor da isolação", "Proteção contra curto-circuito"],
        correta: 2,
        explicacao: "A cor serve para identificação, não para dimensionamento da seção.",
      },
      {
        pergunta: "Após aplicar todos os critérios, qual seção deve ser adotada?",
        opcoes: ["A menor obtida", "A média das obtidas", "A maior obtida", "Sempre 2,5 mm²"],
        correta: 2,
        explicacao: "Adota-se a maior seção resultante, pois ela atende simultaneamente a todos os critérios.",
      },
    ],
  },
  {
    id: "dr",
    titulo: "Proteção diferencial-residual (DR)",
    resumo: "Uso do dispositivo DR de alta sensibilidade (30 mA) como proteção adicional contra choques.",
    aulas: [
      {
        titulo: "O que o DR faz",
        texto:
          "O dispositivo DR compara a corrente que entra e a que sai do circuito. Se houver diferença acima do seu limiar (corrente de fuga, por exemplo passando por uma pessoa para a terra), ele desliga o circuito.",
      },
      {
        titulo: "Onde o DR de 30 mA é obrigatório",
        texto:
          "A NBR 5410 exige DR de alta sensibilidade (corrente diferencial-residual nominal igual ou inferior a 30 mA) como proteção adicional em circuitos que sirvam pontos em locais com banheira ou chuveiro, tomadas em áreas externas, tomadas internas que possam alimentar equipamentos na área externa, e pontos em cozinhas, copas, lavanderias, áreas de serviço e garagens, entre outros locais molhados ou úmidos.",
      },
      {
        titulo: "DR não substitui o disjuntor",
        texto:
          "O DR protege contra correntes de fuga, mas não protege contra sobrecarga nem curto-circuito entre fases ou fase-neutro. Por isso, é usado em conjunto com disjuntores termomagnéticos (ou na forma de DDR, que combina as duas funções).",
      },
    ],
    questoes: [
      {
        pergunta: "Qual a sensibilidade máxima do DR exigido como proteção adicional contra choques?",
        opcoes: ["10 mA", "30 mA", "300 mA", "500 mA"],
        correta: 1,
        explicacao: "A proteção adicional exige DR de alta sensibilidade, com corrente nominal igual ou inferior a 30 mA.",
      },
      {
        pergunta: "Em qual destes locais o DR de 30 mA é exigido?",
        opcoes: ["Banheiro com chuveiro", "Apenas no quadro de medição", "Somente em indústrias", "Somente em iluminação de sala"],
        correta: 0,
        explicacao: "Locais com banheira ou chuveiro estão entre os casos obrigatórios.",
      },
      {
        pergunta: "Tomadas em área externa precisam de DR de 30 mA?",
        opcoes: ["Não", "Sim", "Apenas se forem de 20 A", "Apenas em área rural"],
        correta: 1,
        explicacao: "Tomadas em áreas externas devem ter proteção adicional por DR de 30 mA.",
      },
      {
        pergunta: "O DR, sozinho, protege o circuito contra curto-circuito fase-neutro?",
        opcoes: ["Sim, sempre", "Não, é necessário disjuntor ou DDR", "Sim, se for de 30 mA", "Sim, se for tetrapolar"],
        correta: 1,
        explicacao: "O DR puro detecta fuga à terra; sobrecarga e curto-circuito exigem disjuntor.",
      },
      {
        pergunta: "Qual princípio o DR utiliza para atuar?",
        opcoes: [
          "Aumento de temperatura do condutor",
          "Diferença entre corrente que entra e que sai do circuito",
          "Queda de tensão na carga",
          "Variação de frequência da rede",
        ],
        correta: 1,
        explicacao: "O DR mede a soma vetorial das correntes; uma diferença indica fuga.",
      },
    ],
  },
  {
    id: "dps",
    titulo: "DPS e divisão de circuitos",
    resumo: "Proteção contra surtos e boas práticas de divisão de circuitos em instalações de baixa tensão.",
    aulas: [
      {
        titulo: "O que é o DPS",
        texto:
          "O Dispositivo de Proteção contra Surtos (DPS) limita sobretensões transitórias, como as causadas por descargas atmosféricas ou manobras na rede, desviando a corrente de surto para o sistema de aterramento.",
      },
      {
        titulo: "Onde instalar o DPS",
        texto:
          "O DPS é instalado normalmente no quadro de distribuição, junto à origem da instalação, ligado entre os condutores vivos e o condutor de proteção (PE). Sua eficácia depende de um aterramento adequado e de ligações curtas.",
      },
      {
        titulo: "Divisão de circuitos",
        texto:
          "A NBR 5410 exige que os circuitos de iluminação sejam separados dos circuitos de tomadas. Equipamentos com corrente nominal superior a 10 A, como chuveiros e fornos elétricos, devem ter circuito independente (tomada de uso específico). A divisão facilita manutenção, limita o efeito de falhas e reduz as seções necessárias.",
      },
    ],
    questoes: [
      {
        pergunta: "Qual a função principal do DPS?",
        opcoes: [
          "Proteger contra sobrecarga",
          "Limitar sobretensões transitórias",
          "Medir o consumo de energia",
          "Detectar corrente de fuga",
        ],
        correta: 1,
        explicacao: "O DPS limita sobretensões transitórias desviando o surto para a terra.",
      },
      {
        pergunta: "Para onde o DPS desvia a corrente de surto?",
        opcoes: ["Para o neutro da carga", "Para o sistema de aterramento", "Para o medidor", "Para o disjuntor geral"],
        correta: 1,
        explicacao: "A corrente de surto é escoada para o aterramento através do condutor de proteção.",
      },
      {
        pergunta: "Iluminação e tomadas podem ficar no mesmo circuito segundo a NBR 5410?",
        opcoes: ["Sim, sempre", "Não, devem ser circuitos separados", "Sim, se a potência for baixa", "Sim, em cozinhas"],
        correta: 1,
        explicacao: "A norma exige circuitos distintos para iluminação e tomadas.",
      },
      {
        pergunta: "Um chuveiro elétrico deve ser ligado em:",
        opcoes: [
          "Circuito de iluminação do banheiro",
          "Circuito compartilhado de tomadas",
          "Circuito independente",
          "Qualquer circuito com DR",
        ],
        correta: 2,
        explicacao: "Equipamentos acima de 10 A exigem circuito independente.",
      },
      {
        pergunta: "Qual fator é decisivo para a eficácia do DPS?",
        opcoes: ["Cor do quadro", "Aterramento adequado e ligações curtas", "Seção do circuito de iluminação", "Altura da tomada"],
        correta: 1,
        explicacao: "Sem aterramento adequado e com cabos longos, o DPS perde eficácia.",
      },
    ],
  },
  {
    id: "aterramento",
    titulo: "Aterramento e esquema TN-S",
    resumo: "Conceitos de aterramento, condutor de proteção e o esquema TN-S.",
    aulas: [
      {
        titulo: "Função do aterramento",
        texto:
          "O aterramento de proteção oferece um caminho de baixa impedância para correntes de falta, permitindo a atuação dos dispositivos de proteção e reduzindo tensões de contato perigosas em massas metálicas.",
      },
      {
        titulo: "Notação dos esquemas",
        texto:
          "Na notação da NBR 5410, a primeira letra indica a situação da alimentação em relação à terra (T: ponto diretamente aterrado). A segunda indica a situação das massas (N: massas ligadas ao ponto aterrado da alimentação). Letras seguintes indicam a disposição dos condutores neutro e de proteção: S (separados) e C (combinados em um único condutor PEN).",
      },
      {
        titulo: "Esquema TN-S",
        texto:
          "No TN-S, o neutro (N) e o condutor de proteção (PE) são condutores distintos em toda a instalação. O PE é identificado pela cor verde-amarela (ou verde) e não deve ser seccionado nem usado como neutro.",
      },
    ],
    questoes: [
      {
        pergunta: "No esquema TN-S, neutro e condutor de proteção são:",
        opcoes: ["Um único condutor PEN", "Condutores separados", "Dispensáveis", "Ligados apenas na tomada"],
        correta: 1,
        explicacao: "A letra S indica que N e PE são separados em toda a instalação.",
      },
      {
        pergunta: "Qual a cor de identificação do condutor de proteção (PE)?",
        opcoes: ["Azul-claro", "Preta", "Verde-amarela ou verde", "Vermelha"],
        correta: 2,
        explicacao: "O PE é identificado pela dupla coloração verde-amarela ou pela cor verde.",
      },
      {
        pergunta: "Na notação TN, o que indica a letra N?",
        opcoes: [
          "Massas ligadas ao ponto aterrado da alimentação",
          "Neutro isolado",
          "Ausência de aterramento",
          "Neutro seccionado",
        ],
        correta: 0,
        explicacao: "A segunda letra N indica que as massas estão ligadas ao ponto da alimentação aterrado.",
      },
      {
        pergunta: "O condutor de proteção pode ser usado como neutro?",
        opcoes: ["Sim", "Não", "Somente em iluminação", "Somente em 220 V"],
        correta: 1,
        explicacao: "O PE tem função exclusiva de proteção e não deve conduzir corrente de carga.",
      },
      {
        pergunta: "Qual a principal função do aterramento de proteção?",
        opcoes: [
          "Aumentar a tensão da rede",
          "Oferecer caminho de baixa impedância para correntes de falta",
          "Reduzir o consumo de energia",
          "Substituir o disjuntor",
        ],
        correta: 1,
        explicacao: "Com caminho de baixa impedância, a proteção atua rapidamente e a tensão de contato é reduzida.",
      },
    ],
  },
  {
    id: "fotovoltaico",
    titulo: "Noções de dimensionamento fotovoltaico",
    resumo: "Cálculo básico de potência de um sistema fotovoltaico conectado à rede.",
    aulas: [
      {
        titulo: "Dados de entrada",
        texto:
          "O ponto de partida é o consumo médio mensal (kWh/mês), obtido do histórico da conta de energia, e a irradiação solar do local, expressa em horas de sol pleno (HSP), equivalente a kWh/m² por dia.",
      },
      {
        titulo: "Cálculo da potência",
        texto:
          "Uma estimativa usual é: potência (kWp) = consumo diário (kWh/dia) / (HSP x rendimento do sistema). O consumo diário é o mensal dividido por 30. O rendimento (performance ratio) considera perdas por temperatura, cabos, sujeira e inversor, ficando tipicamente entre 0,75 e 0,85.",
      },
      {
        titulo: "Número de módulos e inversor",
        texto:
          "O número de módulos é a potência calculada dividida pela potência de cada módulo, arredondado para cima. O inversor é escolhido com potência compatível com o arranjo, respeitando os limites de tensão e corrente de entrada indicados pelo fabricante. A instalação do arranjo segue a NBR 16690.",
      },
    ],
    questoes: [
      {
        pergunta: "O que significa HSP?",
        opcoes: ["Horas de sol pleno", "Hora solar de pico de tensão", "Horário de serviço padrão", "Potência solar horária"],
        correta: 0,
        explicacao: "HSP é a irradiação diária expressa em horas equivalentes a 1000 W/m².",
      },
      {
        pergunta: "Consumo de 450 kWh/mês, HSP 5 e rendimento 0,75. Qual a potência aproximada?",
        opcoes: ["2 kWp", "3 kWp", "4 kWp", "6 kWp"],
        correta: 2,
        explicacao: "450 / 30 = 15 kWh/dia; 15 / (5 x 0,75) = 4 kWp.",
      },
      {
        pergunta: "Sistema de 4 kWp com módulos de 550 W. Quantos módulos são necessários?",
        opcoes: ["6", "7", "8", "9"],
        correta: 2,
        explicacao: "4000 / 550 = 7,27; arredondando para cima, 8 módulos.",
      },
      {
        pergunta: "O que o rendimento do sistema (performance ratio) representa?",
        opcoes: [
          "A eficiência apenas do módulo",
          "As perdas globais do sistema (temperatura, cabos, sujeira, inversor)",
          "A tarifa de energia",
          "A inclinação do telhado",
        ],
        correta: 1,
        explicacao: "O rendimento agrega as perdas do sistema completo.",
      },
      {
        pergunta: "Qual norma brasileira trata das instalações elétricas de arranjos fotovoltaicos?",
        opcoes: ["NBR 5410", "NBR 16690", "NBR 5419", "NBR 14039"],
        correta: 1,
        explicacao: "A NBR 16690 estabelece requisitos para arranjos fotovoltaicos.",
      },
    ],
  },
];

export function notaModulo(acertos, total) {
  if (!total) return 0;
  return Math.round((acertos / total) * 100) / 10;
}
