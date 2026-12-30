import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {entender, heroSite, umSoSite, recursosSite, duvidasSite, alivioSite, fixoSite} from '../dist/entrada.mjs';
import {quadrosMarkup, LOOP} from '../dist/face-alive.mjs';

const dist = new URL('../dist/', import.meta.url);
const read = name => fs.readFileSync(new URL(name, dist), 'utf8');
const icon = name => `<svg data-i="${name}"></svg>`;
const page = [heroSite, umSoSite, recursosSite, duvidasSite, alivioSite, fixoSite].map(part => part(icon)).join('');

test('entrada: pedido de socorro mostra o CVV antes de qualquer outra regra', () => {
  for (const text of ['quero morrer', 'Não aguento mais viver, paguei tudo', 'pensei em suicídio'])
    assert.deepEqual([entender(text)[2], entender(text)[4]], ['Ligue 188, CVV', true], text);
});

test('entrada: a frase vai para a área certa e o resto vira tarefa', () => {
  const area = text => entender(text)[1];
  assert.equal(area('gastei 45 no mercado'), 'Finanças');
  assert.equal(area('dentista amanhã às 15h'), 'Agenda');
  assert.equal(area('onde está o contrato'), 'Meus Arquivos');
  assert.equal(area('quero abrir um negócio'), 'Impulso');
  assert.equal(area('regar as plantas'), 'Tarefas');
});

test('entrada: mostra o Mentra Futuro com uma conta de exemplo que fecha', () => {
  assert.match(page, /Mentra Futuro/);
  assert.equal(entender('quero viajar em março')[1], 'Mentra Futuro');
  // Geladeira de R$ 2.800, com R$ 1.500 guardados e R$ 600 de sobra por mês.
  const paths = page.match(/<ol class="dx-out"[\s\S]*?<\/ol>/)[0];
  for (const text of ['Faltam R$ 1.300', 'Esperar 3 meses', 'Sobram R$ 500']) assert.ok(paths.includes(text), text);
});

test('entrada: imagens usadas existem e o estilo está ligado por último', () => {
  const screens = [...read('entrada.mjs').matchAll(/,'([a-z]*)'\]/g)].map(m => m[1]).filter(name => fs.existsSync(new URL(`assets/telas/${name}.webp`, dist)));
  assert.equal(screens.length, 6);
  const svg = quadrosMarkup('qa');
  const frames = [...svg.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  assert.equal(frames.length, 10);
  for (const file of frames) assert.ok(fs.existsSync(new URL(file, dist)), file);
  const html = read('index.html');
  assert.ok(html.indexOf('entrada.css') > html.indexOf('motion.css'));
});

test('entrada: a animação do rosto fecha o ciclo e tem tempos válidos', () => {
  const svg = quadrosMarkup('qa');
  for (const [, keys, values] of svg.matchAll(/keyTimes="([^"]+)" values="([^"]+)"/g)) {
    const t = keys.split(';').map(Number), v = values.split(';');
    assert.equal(t.length, v.length);
    assert.equal(t[0], 0);
    assert.ok(t.every((x, i) => x <= 1 && (i === 0 || x >= t[i - 1])), keys);
    assert.equal(v.at(-1), '0');
  }
  for (const match of svg.matchAll(/dur="([\d.]+)s"[^>]*repeatCount="indefinite"/g)) assert.equal(Number(match[1]), LOOP);
});

test('entrada: o estilo só vale na página de entrada', () => {
  const css = read('entrada.css').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const rule of css.matchAll(/(?:^|[{}])\s*([^{}@]+)\{/g)) {
    if (/^(from|to|\d+%)/.test(rule[1].trim())) continue;
    assert.match(rule[1], /\.(site|portal|nova-site|hs|rs|um|pk|dv|dx)(-|\b)/, rule[1]);
  }
});
