/* Админка TRAVEL KZ12 — серверная часть (Google Apps Script).

   Что делает: показывает список текстов, цен и картинок сайта, даёт их
   поменять, переводит изменённый текст на четыре языка и кладёт правку
   в GitHub. Дальше GitHub сам пересобирает языковые версии
   (.github/workflows/build-langs.yml), а GitHub Pages выкладывает сайт.

   Вход: приложение разворачивается с доступом «Только я», поэтому
   Google пускает сюда один аккаунт владельца. Никаких своих паролей
   здесь не хранится и не проверяется.

   Токен GitHub лежит в свойствах скрипта и в браузер не попадает.
   Настройка — см. admin/README.md.

   Файлы проекта: Code.gs, core.js (вставить целиком), Index.html */

var REPO   = PropertiesService.getScriptProperties().getProperty('GITHUB_REPO');
var TOKEN  = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
var BRANCH = 'main';
var LANGS  = ['en', 'de', 'fr', 'it'];

function doGet() {
  if (!REPO || !TOKEN) {
    return HtmlService.createHtmlOutput(
      '<p style="font:16px system-ui;padding:24px">Админка не настроена: ' +
      'в свойствах скрипта нет GITHUB_REPO или GITHUB_TOKEN. ' +
      'См. admin/README.md в репозитории сайта.</p>');
  }
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Админка TRAVEL KZ12')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ---------- GitHub ---------- */

function ghUrl(path) {
  return 'https://api.github.com/repos/' + REPO + '/contents/' + path;
}

function ghFetch(url, options) {
  options = options || {};
  options.headers = {
    Authorization: 'Bearer ' + TOKEN,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  options.muteHttpExceptions = true;
  var res = UrlFetchApp.fetch(url, options);
  var code = res.getResponseCode();
  if (code >= 400) {
    var msg = code + ' от GitHub';
    try { msg += ': ' + JSON.parse(res.getContentText()).message; } catch (e) {}
    throw new Error(msg);
  }
  return JSON.parse(res.getContentText());
}

/* Читает текстовый файл репозитория. Возвращает и sha — он нужен,
   чтобы запись не затёрла чужую правку. */
function ghRead(path) {
  var r = ghFetch(ghUrl(path) + '?ref=' + BRANCH);
  /* Содержимое GitHub отдаёт только для файлов до 1 МБ. index.html сейчас
     занимает четверть предела, но пусть ошибка будет понятной, а не
     «не могу прочитать null». */
  if (!r.content) throw new Error('Файл слишком большой для чтения через GitHub: ' + path);
  var bytes = Utilities.base64Decode(r.content.replace(/\n/g, ''));
  return { text: Utilities.newBlob(bytes).getDataAsString('UTF-8'), sha: r.sha };
}

function ghWrite(path, base64, sha, message) {
  return ghFetch(ghUrl(path), {
    method: 'put',
    contentType: 'application/json',
    payload: JSON.stringify({
      message: message, content: base64, sha: sha, branch: BRANCH
    })
  });
}

/* Правка файла с защитой от гонки: если между чтением и записью файл
   изменился (например, робот пересобрал языки), GitHub вернёт 409 —
   перечитываем и применяем правку заново, а не затираем свежее. */
function editFile(path, message, change) {
  for (var attempt = 1; attempt <= 3; attempt++) {
    var cur = ghRead(path);
    var next = change(cur.text);
    if (next === cur.text) return { changed: false };
    try {
      ghWrite(path, Utilities.base64Encode(next, Utilities.Charset.UTF_8), cur.sha, message);
      return { changed: true };
    } catch (e) {
      if (attempt === 3 || String(e).indexOf('409') === -1) throw e;
      Utilities.sleep(1200);
    }
  }
}

/* ---------- то, что вызывает интерфейс ---------- */

function loadContent() {
  var html = ghRead('index.html').text;
  var T = readDict(html);
  var fields = extractFields(html).concat(extractPlaceholders(html)).map(function (f) {
    f.translated = LANGS.every(function (l) { return T[l] && T[l][f.key]; });
    return f;
  });
  return {
    sections: SECTIONS.map(function (s) { return s[1]; }),
    fields: fields,
    prices: extractPrices(html)
  };
}

/* Список картинок берём из самого репозитория, а не из таблицы в коде:
   добавится файл — появится в админке сам. */
function listImages() {
  var groups = [
    ['tours',  'Фото туров'],
    ['Galery', 'Галерея'],
    ['BG',     'Фоны']
  ];
  return groups.map(function (g) {
    var items = ghFetch(ghUrl(g[0]) + '?ref=' + BRANCH)
      .filter(function (f) { return f.type === 'file' && /\.(jpg|jpeg|webp|png)$/i.test(f.name); })
      .map(function (f) {
        return { path: g[0] + '/' + f.name, name: f.name, size: f.size };
      });
    return { dir: g[0], title: g[1], items: items };
  });
}

function saveText(key, value, isPlaceholder) {
  if (!key) throw new Error('Не указано поле');
  var tr = {};
  LANGS.forEach(function (l) { tr[l] = translate(value, l); });
  var r = editFile('index.html', 'Правка текста из админки: ' + key, function (html) {
    var out = isPlaceholder ? setPlaceholder(html, key, value) : setField(html, key, value);
    var T = readDict(out);
    LANGS.forEach(function (l) { if (T[l]) T[l][key] = tr[l]; });
    return writeDict(out, T);
  });
  return { ok: true, changed: r.changed, translations: tr };
}

function savePrice(id, value) {
  value = String(value).trim();
  if (!value) throw new Error('Пустая цена');
  var r = editFile('index.html', 'Правка цены из админки', function (html) {
    return setPrice(html, id, value);
  });
  return { ok: true, changed: r.changed };
}

/* Картинка приходит из браузера уже уменьшенной — см. Index.html.
   Путь берём из списка существующих, новых файлов не заводим. */
function saveImage(path, base64) {
  if (!/^(tours|Galery|BG)\/[A-Za-z0-9._-]+$/.test(path)) throw new Error('Недопустимый путь: ' + path);
  var sha;
  try { sha = ghFetch(ghUrl(path) + '?ref=' + BRANCH).sha; }
  catch (e) { throw new Error('Такой картинки на сайте нет: ' + path); }
  ghWrite(path, base64, sha, 'Замена картинки из админки: ' + path);
  return { ok: true };
}

/* Машинный перевод. contentType html — чтобы теги внутри текста
   (<br>, <strong>, ссылки) пережили перевод и вёрстка не развалилась. */
function translate(value, lang) {
  var isHtml = /<\w/.test(value);
  return LanguageApp.translate(value, 'ru', lang, { contentType: isHtml ? 'html' : 'text' });
}
