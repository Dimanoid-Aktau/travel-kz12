/* Ядро админки: разбор index.html и точечные правки в нём.

   Чистые функции без обращений к сети и к Google — поэтому их можно
   прогнать в Node (npm-зависимостей нет, см. admin/core.test.js).
   Этот же файл вставляется в Apps Script как есть: экспорт внизу
   защищён проверкой, которой в Apps Script не существует.

   Правило: ничего не менять регулярками там, где можно разобрать и
   собрать заново. Словарь переводов — 62 КБ, одна неудачная замена
   ломает весь сайт. */

/* Разделы в том порядке, в котором они идут на странице.
   Ключ — приставка data-i18n, значение — что увидит человек. */
var SECTIONS = [
  ['hero',    'Первый экран'],
  ['stats',   'Цифры под первым экраном'],
  ['routes',  'Заголовок раздела «Маршруты»'],
  ['tour1',   'Тур 1 — однодневный'],
  ['tour2',   'Тур 2 — трёхдневный'],
  ['tour3',   'Тур 3 — пятидневный'],
  ['tour4',   'Тур 4 — семидневный'],
  ['tour5',   'Тур 5 — восьмидневный'],
  ['price',   'Подписи к ценам'],
  ['tour',    'Кнопки у туров'],
  ['map',     'Карта'],
  ['route',   'Точки на карте'],
  ['why',     'Раздел «Почему мы»'],
  ['guide',   'Гид'],
  ['gallery', 'Галерея'],
  ['booking', 'Заголовок формы брони'],
  ['form',    'Поля формы брони'],
  ['faq',     'Частые вопросы'],
  ['reviews', 'Отзывы'],
  ['nav',     'Меню'],
  ['footer',  'Подвал'],
  ['wx',      'Погода']
];

/* Тот же разбор узлов, что и в tools/build-langs.mjs: второго способа
   читать разметку не заводим, иначе они разойдутся. */
var NODE_RE = /<(\w+)([^>]*\bdata-i18n="([^"]+)"[^>]*)>([\s\S]*?)<\/\1>/g;

function sectionOf(key) {
  var p = key.split('.')[0];
  for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i][0] === p) return SECTIONS[i][1];
  return 'Прочее';
}

/* Все редактируемые тексты. Один ключ может стоять в разметке
   несколько раз (например «Подробно» у каждого тура) — в списке он
   один, правка расходится по всем местам сразу. */
function extractFields(html) {
  var out = [], seen = {}, m;
  NODE_RE.lastIndex = 0;
  while ((m = NODE_RE.exec(html))) {
    var key = m[3], inner = m[4];
    if (seen[key]) continue;
    seen[key] = true;
    out.push({
      key: key,
      section: sectionOf(key),
      /* Отступы из исходника человеку показывать нечего: в поле ввода
         они выглядят как пустая первая строка, а вёрстке безразличны. */
      html: inner.trim(),
      rich: /<\w/.test(inner)          // внутри есть разметка — править как текст нельзя
    });
  }
  return out;
}

function setField(html, key, inner) {
  var hits = 0, re = new RegExp(
    '(<(\\w+)([^>]*\\bdata-i18n="' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*)>)([\\s\\S]*?)(</\\2>)', 'g');
  var next = html.replace(re, function (_, open, tag, attrs, old, close) { hits++; return open + inner + close; });
  if (!hits) throw new Error('Поле не найдено в разметке: ' + key);
  return next;
}

/* Цены — не переводимый текст, а отдельная разметка: числа одинаковы
   на всех языках, поэтому в словаре их нет. В карточке их две и лежат
   они по-разному: за человека в своём теге, за машину — внутри <b>. */
var PRICE_KINDS = [
  ['за человека', /(<span class="tour-price-val">)([^<]*)(<\/span>)/g],
  ['за машину',   /(<div class="tour-price-alt">[\s\S]*?<b>)([^<]*)(<\/b>)/g]
];

function extractPrices(html) {
  var out = [];
  PRICE_KINDS.forEach(function (kind, k) {
    var re = kind[1], m, tour = 0;
    re.lastIndex = 0;
    while ((m = re.exec(html))) {
      tour++;
      out.push({ id: k + ':' + (tour - 1), tour: tour, kind: kind[0], value: m[2] });
    }
  });
  return out;
}

function setPrice(html, id, value) {
  var parts = String(id).split(':'), k = Number(parts[0]), want = Number(parts[1]);
  var kind = PRICE_KINDS[k];
  if (!kind) throw new Error('Неизвестный вид цены: ' + id);
  var i = 0, found = false;
  kind[1].lastIndex = 0;
  var next = html.replace(kind[1], function (all, open, old, close) {
    var hit = (i++ === want);
    if (hit) found = true;
    return hit ? open + value + close : all;
  });
  if (!found) throw new Error('Цена не найдена: ' + id);
  return next;
}

/* Словарь переводов: разбираем целиком и собираем заново.
   Точечная замена внутри 62 КБ упакованного кода слишком легко бьёт
   соседний ключ, а поломка словаря кладёт все четыре языка. */
var DICT_RE = /(\n    const T = )(\{[\s\S]*?\n    \})(;)/;

function readDict(html) {
  var m = html.match(DICT_RE);
  if (!m) throw new Error('Словарь переводов не найден');
  return new Function('return ' + m[2])();
}

function writeDict(html, T) {
  var langs = Object.keys(T);
  var body = langs.map(function (lang) {
    var keys = Object.keys(T[lang]);
    var rows = keys.map(function (k) {
      return '        ' + JSON.stringify(k) + ': ' + JSON.stringify(T[lang][k]);
    });
    return '      ' + lang + ': {\n' + rows.join(',\n') + '\n      }';
  }).join(',\n');
  var next = html.replace(DICT_RE, function (_, head, _old, tail) {
    return head + '{\n' + body + '\n    }' + tail;
  });
  readDict(next);                      // собранное обязано читаться обратно
  return next;
}

if (typeof module !== 'undefined') module.exports = {
  SECTIONS: SECTIONS, extractFields: extractFields, setField: setField,
  extractPrices: extractPrices, setPrice: setPrice,
  readDict: readDict, writeDict: writeDict
};
