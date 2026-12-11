/* Собирает en.html, de.html, fr.html, it.html из index.html.
   Переводы берёт из словаря T, который и так лежит в index.html, —
   второго источника правды нет, поэтому языки не разъезжаются.

   ЗАПУСКАТЬ ПОСЛЕ ЛЮБОЙ ПРАВКИ index.html:  node tools/build-langs.mjs
   Иначе языковые страницы останутся со старым текстом.

   Почему файлы в корне, а не /en/: тогда все относительные пути
   (BG/, Galery/, tours/, privacy.html) работают без переписывания. */

import { readFileSync, writeFileSync } from 'node:fs';

const SITE = 'https://travel-kz12.com';
const src = readFileSync('index.html', 'utf8');

/* Словарь вынимаем из самого файла и исполняем как есть. */
const i = src.indexOf('const T = {');
const j = src.indexOf('const LANGS', i);
if (i < 0 || j < 0) throw new Error('не найден словарь T в index.html');
const T = new Function('return ' + src.slice(i + 'const T = '.length, j).trim().replace(/;$/, ''))();

/* Заголовок и описание — главный сигнал для поиска, в словаре их нет. */
const META = {
  en: { locale: 'en_US',
    title: 'Mangystau Tours — Bozzhyra, Tuzbair, Sherkala | TRAVEL KZ12',
    desc: 'Guided tours of Mangystau: Bozzhyra, Tuzbair, Sherkala, the Valley of Balls. 4x4 and hiking routes from Aktau, group and private.',
    ogTitle: 'Mangystau tours — the Martian landscapes of Kazakhstan',
    ogDesc: 'Bozzhyra, Tuzbair, Sherkala, the Valley of Balls. Professional tours with experienced guides from Aktau.',
    alt: 'TRAVEL KZ12 — tours in Mangystau' },
  de: { locale: 'de_DE',
    title: 'Mangystau-Touren — Bozzhyra, Tuzbair, Sherkala | TRAVEL KZ12',
    desc: 'Geführte Touren durch Mangystau: Bozzhyra, Tuzbair, Sherkala, Tal der Kugeln. 4x4- und Wanderrouten ab Aktau, in der Gruppe oder privat.',
    ogTitle: 'Mangystau-Touren — die Marslandschaften Kasachstans',
    ogDesc: 'Bozzhyra, Tuzbair, Sherkala, Tal der Kugeln. Professionelle Touren mit erfahrenen Guides ab Aktau.',
    alt: 'TRAVEL KZ12 — Touren in Mangystau' },
  fr: { locale: 'fr_FR',
    title: 'Circuits au Mangystau — Bozzhyra, Tuzbair, Sherkala | TRAVEL KZ12',
    desc: 'Circuits guidés au Mangystau : Bozzhyra, Tuzbair, Sherkala, vallée des Boules. Itinéraires 4x4 et randonnée au départ d’Aktaou, en groupe ou en privé.',
    ogTitle: 'Circuits au Mangystau — les paysages martiens du Kazakhstan',
    ogDesc: 'Bozzhyra, Tuzbair, Sherkala, vallée des Boules. Circuits professionnels avec des guides expérimentés au départ d’Aktaou.',
    alt: 'TRAVEL KZ12 — circuits au Mangystau' },
  it: { locale: 'it_IT',
    title: 'Tour del Mangystau — Bozzhyra, Tuzbair, Sherkala | TRAVEL KZ12',
    desc: 'Tour guidati nel Mangystau: Bozzhyra, Tuzbair, Sherkala, Valle delle Sfere. Itinerari in 4x4 ed escursioni da Aktau, di gruppo o privati.',
    ogTitle: 'Tour del Mangystau — i paesaggi marziani del Kazakistan',
    ogDesc: 'Bozzhyra, Tuzbair, Sherkala, Valle delle Sfere. Tour professionali con guide esperte da Aktau.',
    alt: 'TRAVEL KZ12 — tour nel Mangystau' }
};

const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const setMeta = (h, sel, val) =>
  h.replace(new RegExp('(<meta ' + sel + ' content=")[^"]*(")'), (m, a, b) => a + attr(val) + b);

let built = 0;
for (const [lang, meta] of Object.entries(META)) {
  const d = T[lang];
  if (!d) throw new Error('нет словаря для ' + lang);
  let h = src;

  /* Текст узлов. Проверено: ни один переводимый узел не содержит
     вложенного тега с тем же именем, поэтому пара тегов находится верно. */
  let nodes = 0;
  h = h.replace(/(<(\w+)[^>]*\bdata-i18n="([^"]+)"[^>]*>)([\s\S]*?)(<\/\2>)/g,
    (m, open, tag, key, inner, close) => {
      if (d[key] == null) return m;
      nodes++;
      return open + d[key] + close;
    });

  /* Подсказки в полях формы. */
  h = h.replace(/<[^>]*\bdata-i18n-ph="([^"]+)"[^>]*>/g, (tagStr, key) =>
    d[key] == null ? tagStr : tagStr.replace(/placeholder="[^"]*"/, 'placeholder="' + attr(d[key]) + '"'));

  /* Голова страницы. */
  h = h.replace('<html lang="ru">', `<html lang="${lang}">`);
  h = h.replace(/<title>[^<]*<\/title>/, `<title>${meta.title}</title>`);
  h = setMeta(h, 'name="description"', meta.desc);
  h = setMeta(h, 'property="og:locale"', meta.locale);
  h = setMeta(h, 'property="og:title"', meta.ogTitle);
  h = setMeta(h, 'property="og:description"', meta.ogDesc);
  h = setMeta(h, 'property="og:image:alt"', meta.alt);
  h = setMeta(h, 'property="og:url"', `${SITE}/${lang}.html`);
  h = setMeta(h, 'name="twitter:title"', meta.ogTitle);
  h = setMeta(h, 'name="twitter:description"', meta.ogDesc);
  h = h.replace(`<link rel="canonical" href="${SITE}/">`, `<link rel="canonical" href="${SITE}/${lang}.html">`);

  /* Язык задан адресом: автоопределение выключаем, иначе немецкий браузер
     перепишет английскую страницу и она разойдётся с canonical. */
  h = h.replace('apply(detect());', `apply('${lang}');`);

  writeFileSync(`${lang}.html`, h);
  console.log(`${lang}.html — переведено узлов: ${nodes}`);
  built++;
}
console.log(`готово, страниц: ${built}`);
