import type { Catalogue } from './catalogue';

/** Sinhala of the production screens, machine-drafted. Needs native review before go-live. */
export const siProduction: Catalogue = {
  'production.dispense.title': 'ද්‍රව්‍ය නිකුත් කිරීම',
  'production.dispense.scanOrder': 'ඇණවුම ස්කෑන් කරන්න',
  'production.dispense.scanLot': 'ලොට් එක ස්කෑන් කරන්න',
  'production.dispense.line': 'පේළිය {line}: {item}',
  'production.dispense.toGo': 'තව {quantity}',
  'production.dispense.limits': '{lower} සහ {upper} අතර',
  'production.dispense.quantity': 'බර හෝ ගණන',
  'production.dispense.confirm': 'නිකුත් කරන්න',
  'production.dispense.done': '{item} {quantity} නිකුත් කළා',
  'production.dispense.order': 'ඇණවුම',
  'production.dispense.otherOrder': 'වෙනත් ඇණවුමක්',
  'production.dispense.chooseStock': 'ඔබ ගන්නේ කොතැනින්දැයි තෝරන්න',
  'production.dispense.enterIn': '{unit} වලින් ඇතුළත් කරන්න',
  'production.dispense.quantityInvalid': 'බිංදුවට වැඩි සංඛ්‍යාවක් ඇතුළත් කරන්න, උදා: 12.5.',
  'production.dispense.otherItem': '{code} හි මෙම ඇණවුමට තවම අවශ්‍ය අයිතමයක් නැත.',
  'production.dispense.nothingLeft': 'මෙම ශාඛාවේ {code} කිසිවක් ඉතිරි නැත.',
  'production.dispense.orderForbidden':
    'ඔබට නිෂ්පාදන ඇණවුම් බැලීමට අවසර නැත. ඔබේ පරිපාලකගෙන් විමසන්න.',
  'production.dispense.locked':
    'අවසන් යැවීමට පිළිතුරක් ලැබුණේ නැත. ස්කෑන් කිරීමට පෙර එය නැවත යවන්න.',
  'production.dispense.orderNotFound': '{number} අංකයෙන් විවෘත ඇණවුමක් නැත.',
  'production.dispense.forbidden':
    'ඔබට මෙම ශාඛාවේ ද්‍රව්‍ය නිකුත් කිරීමට අවසර නැත. ඔබේ පරිපාලකගෙන් විමසන්න.',
  'production.dispense.signedOut': 'ඔබේ පිවිසුම අවසන්. නැවත පිවිස, පසුව නිකුත් කරන්න.',
  'production.dispense.sendFailed':
    'පිළිතුර ලැබුණේ නැත. එය නැවත යවන්න; එය කිසිදා දෙවරක් නිකුත් නොවේ.',
  'production.off.scanning': 'ස්කෑන් එක කියවමින්: පිළිතුර සඳහා රැඳී සිටින්න',
  'production.off.scannedTooSoon':
    'පෙර ස්කෑන් එක කියවමින් තිබියදී {code} ස්කෑන් කළා, එබැවින් කිසිවක් ගත්තේ නැත. එකින් එක නැවත ස්කෑන් කරන්න.',
  'production.pack.title': 'ඇසුරුම් කරන්න',
  'production.pack.scanLot': 'ඇසුරුම් කරන ලොට් එක ස්කෑන් කරන්න',
  'production.pack.scanPlace': 'කෑලි තබන තැන ස්කෑන් කරන්න',
  'production.pack.from': 'ඇසුරුම් කළේ මෙයින්',
  'production.pack.to': 'තැබුවේ මෙහි',
  'production.pack.pieces': 'කෑලි',
  'production.pack.used': 'ලොට් එකෙන් භාවිත කළ',
  'production.pack.count': '{item} කෑලි',
  'production.pack.confirm': 'කෑලි වාර්තා කරන්න',
  'production.pack.done': '{item} {quantity} වාර්තා කළා',
  'production.pack.countInvalid':
    'කෑලි ගණන පූර්ණ සංඛ්‍යාවක් ලෙස සහ ලොට් එකෙන් භාවිත කළ ප්‍රමාණය ඇතුළත් කරන්න. දෙකම බිංදුවට වැඩි විය යුතුය.',
  'production.pack.nothingToPack': 'ඇණවුම {number} හි ඇසුරුම් කිරීමට කිසිවක් නැත.',
  'production.pack.otherLot': '{code} මෙම ඇණවුමෙන් සෑදූ දෙයක් නොවේ.',
  'production.pack.lotHeld': 'ගුණත්ව අංශය නිදහස් කරන තෙක් ලොට් {lot} රඳවා ඇත.',
  'production.pack.lotBlocked': 'ලොට් {lot} අවහිර කර හෝ හානි වී ඇත, එබැවින් ඇසුරුම් කළ නොහැක.',
  'production.pack.forbidden':
    'ඔබට මෙම ශාඛාවේ නිෂ්පාදනය වාර්තා කිරීමට අවසර නැත. ඔබේ පරිපාලකගෙන් විමසන්න.',
  'production.pack.signedOut': 'ඔබේ පිවිසුම අවසන්. නැවත පිවිස, පසුව කෑලි වාර්තා කරන්න.',
  'production.pack.sendFailed':
    'පිළිතුර ලැබුණේ නැත. එය නැවත යවන්න; කෑලි කිසිදා දෙවරක් වාර්තා නොවේ.',
  'production.pack.expected': 'අපේක්ෂිත භාවිතය: {quantity}',
  'production.pack.loss': 'අලාභය: {quantity}',
  'production.pack.lossUnknown': 'අලාභය නොදනී: ලොට් එකේ {attribute} සඳහා අගයක් නැත.',
};
