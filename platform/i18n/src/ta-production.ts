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
  'production.off.scanning': 'ஸ்கேன் படிக்கப்படுகிறது: பதிலுக்குக் காத்திருக்கவும்',
  'production.off.scannedTooSoon':
    'முந்தைய ஸ்கேன் படிக்கப்படும்போது {code} ஸ்கேன் செய்யப்பட்டது, எனவே எதுவும் எடுக்கப்படவில்லை. ஒவ்வொன்றாக மீண்டும் ஸ்கேன் செய்யவும்.',
  'production.pack.title': 'பேக் செய்',
  'production.pack.scanLot': 'எந்த லாட்டிலிருந்து பேக் செய்கிறீர்களோ அதை ஸ்கேன் செய்யவும்',
  'production.pack.scanPlace': 'துண்டுகள் வைக்கும் இடத்தை ஸ்கேன் செய்யவும்',
  'production.pack.from': 'இதிலிருந்து பேக் ஆனது',
  'production.pack.to': 'வைத்த இடம்',
  'production.pack.pieces': 'துண்டுகள்',
  'production.pack.used': 'லாட்டிலிருந்து பயன்படுத்தியது',
  'production.pack.count': '{item} துண்டுகள்',
  'production.pack.confirm': 'துண்டுகளைப் பதிவுசெய்',
  'production.pack.done': '{item} {quantity} பதிவானது',
  'production.pack.countInvalid':
    'துண்டுகளின் முழு எண்ணையும் லாட்டிலிருந்து பயன்படுத்திய அளவையும் உள்ளிடவும். இரண்டும் பூஜ்யத்தை விடப் பெரிதாக இருக்க வேண்டும்.',
  'production.pack.nothingToPack': 'ஆர்டர் {number}-இல் பேக் செய்ய எதுவும் இல்லை.',
  'production.pack.otherLot': '{code} இந்த ஆர்டரில் தயாரித்தது அல்ல.',
  'production.pack.lotHeld': 'தரப் பிரிவு விடுவிக்கும் வரை லாட் {lot} நிறுத்தி வைக்கப்பட்டுள்ளது.',
  'production.pack.lotBlocked':
    'லாட் {lot} தடுக்கப்பட்டது அல்லது சேதமடைந்தது, எனவே பேக் செய்ய முடியாது.',
  'production.pack.forbidden':
    'இந்தக் கிளையில் உற்பத்தியைப் பதிவுசெய்ய உங்களுக்கு அனுமதி இல்லை. உங்கள் நிர்வாகியிடம் கேளுங்கள்.',
  'production.pack.signedOut':
    'உங்கள் உள்நுழைவு முடிந்தது. மீண்டும் உள்நுழைந்து, பிறகு துண்டுகளைப் பதிவுசெய்யவும்.',
  'production.pack.sendFailed': 'பதில் வரவில்லை. மீண்டும் அனுப்பவும்; துண்டுகள் இருமுறை பதிவாகாது.',
  'production.pack.expected': 'எதிர்பார்க்கும் பயன்பாடு: {quantity}',
  'production.pack.loss': 'இழப்பு: {quantity}',
  'production.pack.lossUnknown': 'இழப்பு தெரியவில்லை: லாட்டில் {attribute} மதிப்பு இல்லை.',
};
