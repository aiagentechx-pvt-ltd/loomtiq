import type { Catalogue } from './catalogue';

/** Tamil of the production screens, machine-drafted. Needs native review before go-live. */
export const taProduction: Catalogue = {
  'production.dispense.title': 'பொருள் வழங்கல்',
  'production.dispense.scanOrder': 'ஆர்டரை ஸ்கேன் செய்யவும்',
  'production.dispense.scanLot': 'லாட்டை ஸ்கேன் செய்யவும்',
  'production.dispense.line': 'வரி {line}: {item}',
  'production.dispense.toGo': 'இன்னும் {quantity}',
  'production.dispense.limits': '{lower} முதல் {upper} வரை',
  'production.dispense.quantity': 'எடை அல்லது எண்ணிக்கை',
  'production.dispense.confirm': 'வழங்கவும்',
  'production.dispense.done': '{item} {quantity} வழங்கப்பட்டது',
  'production.dispense.order': 'ஆர்டர்',
  'production.dispense.otherOrder': 'வேறு ஆர்டர்',
  'production.dispense.chooseStock': 'எங்கிருந்து எடுக்கிறீர்கள் எனத் தேர்ந்தெடுக்கவும்',
  'production.dispense.enterIn': '{unit} அலகில் உள்ளிடவும்',
  'production.dispense.quantityInvalid': 'பூஜ்யத்தை விடப் பெரிய எண்ணை உள்ளிடவும், எ.கா. 12.5.',
  'production.dispense.otherItem': '{code}-இல் இந்த ஆர்டருக்கு இன்னும் தேவையான பொருள் இல்லை.',
  'production.dispense.nothingLeft': 'இந்தக் கிளையில் {code} எதுவும் மீதமில்லை.',
  'production.dispense.orderForbidden':
    'உற்பத்தி ஆர்டர்களைப் பார்க்க உங்களுக்கு அனுமதி இல்லை. உங்கள் நிர்வாகியிடம் கேளுங்கள்.',
  'production.dispense.locked':
    'கடைசியாக அனுப்பியதற்குப் பதில் வரவில்லை. ஸ்கேன் செய்யும் முன் அதை மீண்டும் அனுப்பவும்.',
  'production.dispense.orderNotFound': '{number} என்ற எண்ணில் திறந்த ஆர்டர் இல்லை.',
  'production.dispense.forbidden':
    'இந்தக் கிளையில் பொருள் வழங்க உங்களுக்கு அனுமதி இல்லை. உங்கள் நிர்வாகியிடம் கேளுங்கள்.',
  'production.dispense.signedOut':
    'உங்கள் உள்நுழைவு முடிந்தது. மீண்டும் உள்நுழைந்து, பிறகு வழங்கவும்.',
  'production.dispense.sendFailed':
    'பதில் வரவில்லை. மீண்டும் அனுப்பவும்; இது இருமுறை வழங்கப்படாது.',
};
