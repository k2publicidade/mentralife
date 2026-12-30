// Mensagem do dia: uma frase por dia, a mesma na notificação das 8h e na página que ela abre.
const FRASES=Object.freeze([
 'Um passo de cada vez também é caminho.',
 'Respire fundo. Você não precisa resolver tudo hoje.',
 'Escolha uma coisa importante e comece por ela.',
 'Que Deus abençoe cada passo do seu dia.',
 'Você já venceu dias mais difíceis do que este.',
 'Feito com calma também é bem feito.',
 'O descanso também faz parte da conquista.',
 'Que hoje não falte paz onde você estiver.',
 'Menos pressa, mais presença.',
 'Deus cuida até do que você ainda não consegue ver.',
 'Começar pequeno ainda é começar.',
 'Você não está atrasado. Está no seu tempo.',
 'Faça hoje algo de que o seu amanhã vai gostar.',
 'Agradeça por uma coisa simples antes de começar o dia.',
 'Se pesar, divida. Pedir ajuda também é coragem.',
 'Entregue a Deus o que não cabe nas suas mãos.',
 'Foco é dizer “agora não” para o que pode esperar.',
 'Recomeçar é um jeito bonito de seguir.',
 'Cuide de você com o carinho que dá aos outros.',
 'Ainda dá tempo. Sempre dá para dar um passo.',
 'O que é seu também se constrói nos dias comuns.',
 'Que a sua fé seja maior que a sua pressa.',
 'Organize o que der. O resto, a gente vê junto.',
 'Um dia ruim não apaga o seu caminho.',
 'Celebre o que já deu certo, mesmo que pareça pouco.',
 'Coração calmo enxerga melhor.',
 'Confie: há bênçãos chegando em silêncio.',
 'Você é maior que a sua lista de tarefas.',
 'Hoje, seja gentil com quem você está se tornando.',
 'Deus esteve em cada passo até aqui. Siga em paz.',
]);
export const DAILY_URL='/#/momentos/dia';
export const DAILY_COUNT=FRASES.length;
/** Frase de um dia do calendário (AAAA-MM-DD). Gira pela lista, sem repetir em dias seguidos. */
export function dailyMessage(day){
 const at=Date.parse(day+'T00:00:00Z');if(!Number.isFinite(at))throw new RangeError('Dia inválido.');
 const i=Math.floor(at/86400000)%FRASES.length;return FRASES[(i+FRASES.length)%FRASES.length];
}
