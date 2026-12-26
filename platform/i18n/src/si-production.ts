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
};
