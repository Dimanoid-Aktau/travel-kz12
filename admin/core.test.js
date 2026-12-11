/* Проверка ядра на настоящем index.html: node admin/core.test.js
   Ничего не записывает на диск — работает с текстом в памяти. */
const { readFileSync } = require('node:fs');
const assert = require('node:assert');
const c = require('./core.js');

const html = readFileSync('index.html', 'utf8');
let n = 0;
const ok = (name, fn) => { fn(); console.log('  ок —', name); n++; };

ok('поля находятся и разложены по разделам', () => {
  const f = c.extractFields(html).concat(c.extractPlaceholders(html));
  assert.ok(f.length > 100, 'полей слишком мало: ' + f.length);
  const noSection = f.filter(x => x.section === 'Прочее');
  assert.deepStrictEqual(noSection.map(x => x.key), [], 'ключи без раздела');
  assert.ok(f.some(x => x.rich), 'поля с разметкой не распознаны');
});

ok('повторная запись прочитанного ничего не меняет', () => {
  let once = html;
  for (const f of c.extractFields(html)) once = c.setField(once, f.key, f.html);
  let twice = once;
  for (const f of c.extractFields(once)) twice = c.setField(twice, f.key, f.html);
  assert.strictEqual(twice, once, 'правка не устойчива: второй проход меняет файл');
});

ok('отличие от исходника — только отступы внутри тегов', () => {
  let out = html;
  for (const f of c.extractFields(html)) out = c.setField(out, f.key, f.html);
  const squash = s => s.replace(/>\s+/g, '>').replace(/\s+</g, '<');
  assert.strictEqual(squash(out), squash(html), 'изменился не только пробельный мусор');
});

ok('правка расходится по всем местам одного ключа', () => {
  const out = c.setField(html, 'tour.more', 'ТЕСТ');
  assert.strictEqual((out.match(/>ТЕСТ</g) || []).length, 5, 'ожидалось 5 кнопок');
  assert.strictEqual(out.includes('>Подробно<'), false);
});

ok('несуществующее поле — явная ошибка, а не тихая порча', () => {
  assert.throws(() => c.setField(html, 'нет.такого', 'x'), /не найдено/);
});

ok('цены читаются и пишутся', () => {
  const p = c.extractPrices(html);
  assert.strictEqual(p.length, 10, 'ожидалось 10 цен, найдено ' + p.length);
  assert.strictEqual(p.filter(x => x.kind === 'за человека').length, 5);
  assert.strictEqual(p.filter(x => x.kind === 'за машину').length, 5);
  let out = html;
  p.forEach(x => { out = c.setPrice(out, x.id, x.value); });
  assert.strictEqual(out, html, 'файл изменился при записи прежних цен');
  assert.ok(c.setPrice(html, '0:0', '999 €').includes('>999 €<'));
  assert.ok(c.setPrice(html, '1:4', '888 €').includes('<b>888 €</b>'));
  assert.throws(() => c.setPrice(html, '0:9', 'x'), /не найдена/);
});

ok('словарь переводов переживает разбор и обратную сборку', () => {
  const T = c.readDict(html);
  assert.deepStrictEqual(Object.keys(T).sort(), ['de', 'en', 'fr', 'it']);
  const back = c.readDict(c.writeDict(html, T));
  assert.deepStrictEqual(back, T, 'словарь исказился');
});

ok('правка перевода меняет только свой ключ', () => {
  const T = c.readDict(html);
  const before = T.en['hero.book'];
  T.en['hero.book'] = 'Book it';
  const T2 = c.readDict(c.writeDict(html, T));
  assert.strictEqual(T2.en['hero.book'], 'Book it');
  assert.strictEqual(T2.de['hero.book'], c.readDict(html).de['hero.book'], 'задет другой язык');
  assert.notStrictEqual(before, 'Book it');
});

ok('разметка с переносами и ссылками не теряется', () => {
  const T = c.readDict(html);
  assert.ok(T.en['routes.title'].includes('<br>'), 'перенос строки пропал');
  const T2 = c.readDict(c.writeDict(html, T));
  assert.strictEqual(T2.en['routes.title'], T.en['routes.title']);
});

ok('вне словаря файл не тронут', () => {
  const out = c.writeDict(html, c.readDict(html));
  const cut = s => s.replace(/const T = \{[\s\S]*?\n    \};/, '«словарь»');
  assert.strictEqual(cut(out), cut(html), 'изменилось что-то за пределами словаря');
});


ok('подсказки в полях формы читаются и пишутся', () => {
  const p = c.extractPlaceholders(html);
  assert.ok(p.length >= 5, 'подсказок найдено ' + p.length);
  assert.ok(p.every(x => x.html), 'есть подсказка с пустым текстом');
  let out = html;
  p.forEach(x => { out = c.setPlaceholder(out, x.key, x.html); });
  assert.strictEqual(out, html, 'файл изменился при записи прежних подсказок');
  assert.ok(c.setPlaceholder(html, p[0].key, 'Проверка').includes('placeholder="Проверка"'));
  assert.throws(() => c.setPlaceholder(html, 'нет.такой', 'x'), /не найдена/);
  assert.throws(() => c.setPlaceholder(html, p[0].key, '<b>зло</b>'), /нельзя использовать/);
  assert.ok(c.setPlaceholder(html, p[0].key, 'Имя "как в паспорте"').includes('&quot;'));
});

console.log('\n  проверок пройдено:', n);
