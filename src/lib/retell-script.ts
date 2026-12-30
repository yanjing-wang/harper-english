// 讲故事的八个提问节点：S01E01 Muddy Puddles 一套，其余集用通用模板
// 英文问题、半句、关键词、示范句都是自己写的，按二年级水平，不照抄任何教辅
import type { Material, RetellNode } from './types';

/** 见「小猪佩奇」S01E01 Muddy Puddles 的八步 */
export const MUDDY_NODES: RetellNode[] = [
  {
    key: 'raining',
    question: 'What is the weather like at the start of the story?',
    starter: 'It is raining, so…',
    keyword: 'raining',
    model: 'It is raining, so Peppa and George must stay inside.',
  },
  {
    key: 'rain stopped',
    question: 'What happens after the rain?',
    starter: 'The rain stopped, so…',
    keyword: 'rain stopped',
    model: 'The rain stopped, so they can go outside.',
  },
  {
    key: 'boots',
    question: 'What do they put on before they go out?',
    starter: 'They put on…',
    keyword: 'boots',
    model: 'They put on their boots and go outside.',
  },
  {
    key: 'more puddles',
    question: 'What can they see outside?',
    starter: 'There are…',
    keyword: 'more puddles',
    model: 'There are more puddles on the road.',
  },
  {
    key: 'big puddle',
    question: 'Which puddle do they like best?',
    starter: 'They find…',
    keyword: 'big puddle',
    model: 'They find one big puddle and jump in it.',
  },
  {
    key: 'Daddy',
    question: 'Who comes to play with them?',
    starter: 'Then comes…',
    keyword: 'Daddy',
    model: 'Then Daddy Pig comes and jumps in the puddle too.',
  },
  {
    key: 'clean up',
    question: 'What must they do after all that jumping?',
    starter: 'After all that jumping, they…',
    keyword: 'clean up',
    model: 'After all that jumping, they clean up and get dry.',
  },
  {
    key: 'jumped together',
    question: 'How does the story end?',
    starter: 'In the end, everyone…',
    keyword: 'jumped together',
    model: 'In the end, everyone jumped together in the puddles.',
  },
];

/** 没有预置内容的集用的通用八步 */
export const GENERIC_NODES: RetellNode[] = [
  {
    key: 'who',
    question: 'Who is in this story?',
    starter: 'The story is about…',
    keyword: 'names',
    model: 'The story is about a family in a cartoon.',
  },
  {
    key: 'where',
    question: 'Where does the story happen?',
    starter: 'It happens…',
    keyword: 'place',
    model: 'It happens at home and outside.',
  },
  {
    key: 'first',
    question: 'What happens first?',
    starter: 'First…',
    keyword: 'first part',
    model: 'First, something fun happens.',
  },
  {
    key: 'then',
    question: 'Then what happens?',
    starter: 'Then…',
    keyword: 'next part',
    model: 'Then the fun gets bigger and bigger.',
  },
  {
    key: 'problem',
    question: 'What is the problem?',
    starter: 'But…',
    keyword: 'problem',
    model: 'But then there is a problem.',
  },
  {
    key: 'help',
    question: 'Who comes to help?',
    starter: 'So…',
    keyword: 'help',
    model: 'So someone in the family comes to help.',
  },
  {
    key: 'fix',
    question: 'How do they fix it?',
    starter: 'After that…',
    keyword: 'fix',
    model: 'After that, they work together and fix it.',
  },
  {
    key: 'ending',
    question: 'How does the story end?',
    starter: 'In the end…',
    keyword: 'ending',
    model: 'In the end, everyone is happy again.',
  },
];

/** 这一集用哪套问题：先认集号/文件名，认不出来就用通用模板 */
export function scriptFor(material: Material | null): { nodes: RetellNode[]; preset: boolean } {
  if (!material) return { nodes: GENERIC_NODES, preset: false };
  const bag = `${material.episode} ${material.title} ${material.fileName}`.toLowerCase();
  const compact = bag.replace(/[^a-z0-9]/g, '');
  const muddy = compact.includes('s01e01') || compact.includes('s1e01') || bag.includes('muddy puddle');
  return muddy ? { nodes: MUDDY_NODES, preset: true } : { nodes: GENERIC_NODES, preset: false };
}
