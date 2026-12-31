// Match task text only. Keep file names and the original request unchanged.
const phrases: [RegExp, string][] = [
  [/veritabani sema(?:si|sini|sinda|sinin)?/g, 'database schema'],
  [/veri model(?:i|ini|inde)?/g, 'data model'],
  [/yabanci anahtar(?:i)?/g, 'foreign key'],
  [/tablo iliski(?:si|sini|leri|lerini)/g, 'table relationship'],
  [/tablo olustur/g, 'create table'],
  [/api sozlesme(?:si|sini|sinde|lerini)?/g, 'api contract'],
  [/api rota(?:si|sini|larini)?/g, 'api route'],
  [/uc nokta(?:si|sini|larini)?/g, 'endpoint'],
  [/http servis(?:i|ini)?/g, 'http service'],
  [/ara katman(?:i)?/g, 'middleware'],
  [/erisim kontrol(?:u|unu|unde)?/g, 'access control'],
  [/guvenli gunluk(?:leme|lemeyi)?/g, 'safe logging'],
  [/kimlik dogrulama(?:yi|si|sini)?/g, 'auth'],
  [/gercek zamanli/g, 'realtime'],
  [/oyun hiss(?:i|ini)/g, 'game feel'],
  [/geri bildirim(?:i)?/g, 'feedback'],
  [/beyin firtinasi/g, 'brainstorm'],
  [/tur koruyucu(?:su|sunu)?/g, 'type guard'],
  [/tur sozlesme(?:si|sini)?/g, 'type contract'],
  [/eslenmis tur(?:u)?/g, 'mapped type'],
  [/yeniden tasarla/g, 'redesign'],
  [/gorsel yon(?:u)?/g, 'visual direction'],
  [/web uygulama(?:si|sini|sinda)?/g, 'web app'],
  [/web sayfa(?:si|sini|sinda)?/g, 'web page'],
  [/acilis sayfa(?:si|sini)?/g, 'landing page'],
  [/web test(?:i|ini|leri|lerini)?/g, 'web test'],
]

const words: Record<string, string> = {
  oyun: 'game',
  kumanda: 'controller',
  girdi: 'input',
  girisi: 'input',
  girisini: 'input',
  mekanik: 'mechanic',
  mekanigi: 'mechanic',
  mekanigini: 'mechanic',
  kavram: 'concept',
  prototip: 'prototype',
  tasarim: 'design',
  yerlesim: 'layout',
  tarayici: 'browser',
  dizin: 'index',
  indeks: 'index',
  sorgu: 'query',
  tablo: 'table',
  gecis: 'migration',
  depolama: 'storage',
  queries: 'query',
  indexes: 'index',
  indices: 'index',
  migrations: 'migration',
  tables: 'table',
  endpoints: 'endpoint',
  contracts: 'contract',
  schemas: 'schema',
  controllers: 'controller',
  mechanics: 'mechanic',
  routes: 'route',
  guards: 'guard',
  models: 'model',
  prototypes: 'prototype',
  games: 'game',
  tests: 'test',
  types: 'type',
  services: 'service',
  relationships: 'relationship',
  authentication: 'auth',
}

function term(token: string) {
  if (Object.hasOwn(words, token)) return words[token]
  for (const suffix of [
    'larini',
    'lerini',
    'sini',
    'sunu',
    'sinda',
    'sunda',
    'unun',
    'inin',
    'unda',
    'inde',
    'lar',
    'ler',
    'unu',
    'ini',
    'yi',
    'yu',
    'si',
    'su',
    'da',
    'de',
    'i',
    'u',
  ]) {
    if (!token.endsWith(suffix)) continue
    const root = token.slice(0, -suffix.length)
    if (Object.hasOwn(words, root)) return words[root]
  }
  return token
}

const canonical = phrases.map(([pattern, word]) => ({
  pattern: new RegExp('\\b(?:' + pattern.source + ')\\b', 'g'),
  word,
}))
const excluded =
  /\b(?:do not|don't|never|exclude|omit|skip|avoid|without|no|not|haric|disinda|degil|(?:degistir|guncelle|duzenle|ekle|yap|kullan|dokun|olustur|sil|dahil et|calistir|incele|test et|uygula|tasarla|sec|duzelt|iyilestir)(?:me|ma)(?:yin|yinizi|dan|den)?)\b/
export function skillIntent(text: string) {
  const normalized = text.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/ı/g, 'i')
  return normalized
    .split(/[,;!?\n]|\.(?!\w)|\b(?:but|ve|ama|ancak|and)\b/)
    .map((part) => {
      let clause = part
        .replace(/[’']/g, "'")
        .replace(
          /\b(godot|supabase|postgresql|mcp|typescript|api|python|sqlite|unity|react)'[a-z]+\b/g,
          '$1',
        )
        .replace(/\bveri tabani\b/g, 'veritabani')
        .replace(/\s+/g, ' ')
        .trim()
      clause = clause.split(/\b(?:without|except|excluding)\b/)[0]
      if (excluded.test(clause)) return ''
      for (const { pattern, word } of canonical) clause = clause.replace(pattern, word)
      return clause.replace(/[a-z]+/g, term)
    })
    .join(' . ')
}
