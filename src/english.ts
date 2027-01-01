export const englishInstructions = [
  'You can discuss the work in the language of the user.',
  'Write all project content in ASD-STE100 Simplified Technical English.',
  'Use English for phase and sprint names, task details, steps, decisions, rules, test results, evidence, memory, comments, documentation, and new interface text.',
  'Use short sentences in the active voice. Give one instruction in each sentence. Use the same term for the same item.',
  'Keep exact project names, paths, commands, identifiers, quotations, test data, and existing labels. Put literal values in backticks.',
].join(' ')

// Catch common language errors without rewriting user data or legacy tasks.
// This check does not certify the full ASD-STE100 dictionary.
// Only inspect project prose. Do not apply the interface locale to technical records.
function projectProse(value: string) {
  return value.replace(/`[^`\n]*`|"[^"\n]*"|“[^”\n]*”|\S*[\\/]\S+|\S+\.\w+\b/gu, ' ')
}

export function checkEnglish(value: unknown, label: string) {
  if (typeof value !== 'string') return
  const input = projectProse(value)
  for (const sentence of input.split(/[.!?;·|\n]+/u)) {
    const words =
      sentence
        .normalize('NFC')
        .replaceAll('İ', 'I')
        .toLowerCase()
        .match(/\p{L}+/gu) ?? []
    const foreign = words.filter(
      (w) =>
        /[^a-z]/u.test(w) ||
        /^(ve|veya|için|ile|bir|olan|yeni|ekle|görev|dosya|testleri|tamamla|kontrol|çalıştır|kaydet|değiştir|güncelle|kullan|yap|planı|gerekli|sonuç|düzelt|işlem|arama|kayıt|oluştur|kriterleri|gerekiyor|yapıldı|tamamlandı|et|edildi)$/u.test(
          w,
        ),
    )
    if (foreign.length >= 2 || (foreign.length && words.length <= 2))
      throw Error('Use STE-100 English for ' + label + '. Put literal values in backticks.')
    const limit = label === 'implementationSteps' || label === 'progress' ? 20 : 25
    if (words.length > limit)
      throw Error(
        'Use shorter sentences for ' + label + '. Use at most ' + limit + ' words per sentence.',
      )
  }
}
