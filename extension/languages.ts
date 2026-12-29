const codes = 'af sq ar az eu be bn bs bg ca zh hr cs da nl en et fi fr gl de el gu he hi hu is id it ja kn kk ko lv lt mk ms ml mr no fa pl pt pa ro ru sr sk sl es su sw sv tl ta te th tr uk ur uz vi cy'.split(' ')
export const names = new Intl.DisplayNames(['en'], { type: 'language' })
export const languages = codes.map(code => ({ code, name: names.of(code)! }))
  .sort((a, b) => a.name.localeCompare(b.name))
const locale = (navigator.language ?? 'en').split('-')[0]
export const defaultTarget = codes.includes(locale) ? locale : 'en'
