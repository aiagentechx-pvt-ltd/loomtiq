import type { Catalogue } from './catalogue';

/** Hindi of the production screens, machine-drafted. Needs native review before go-live. */
export const hiProduction: Catalogue = {
  'production.dispense.title': 'सामग्री निकालें',
  'production.dispense.scanOrder': 'ऑर्डर स्कैन करें',
  'production.dispense.scanLot': 'लॉट स्कैन करें',
  'production.dispense.line': 'लाइन {line}: {item}',
  'production.dispense.toGo': '{quantity} बाकी',
  'production.dispense.limits': '{lower} और {upper} के बीच',
  'production.dispense.quantity': 'वज़न या गिनती',
  'production.dispense.confirm': 'निकालें',
  'production.dispense.done': '{item} का {quantity} निकाला गया',
  'production.dispense.order': 'ऑर्डर',
  'production.dispense.otherOrder': 'दूसरा ऑर्डर',
  'production.dispense.chooseStock': 'चुनें कि कहाँ से ले रहे हैं',
  'production.dispense.enterIn': '{unit} में लिखें',
  'production.dispense.quantityInvalid': 'शून्य से बड़ी संख्या लिखें, जैसे 12.5।',
  'production.dispense.otherItem': '{code} में ऐसा कोई आइटम नहीं है जो इस ऑर्डर को अभी चाहिए।',
  'production.dispense.nothingLeft': 'इस ब्रांच में {code} का कुछ भी नहीं बचा है।',
  'production.dispense.orderForbidden': 'आप उत्पादन ऑर्डर नहीं देख सकते। अपने एडमिन से पूछें।',
  'production.dispense.locked':
    'पिछली बार भेजने का जवाब नहीं आया। स्कैन करने से पहले उसे फिर भेजें।',
  'production.dispense.orderNotFound': '{number} नंबर का कोई खुला ऑर्डर नहीं है।',
  'production.dispense.forbidden': 'आप इस ब्रांच में सामग्री नहीं निकाल सकते। अपने एडमिन से पूछें।',
  'production.dispense.signedOut': 'आपका साइन-इन खत्म हो गया है। फिर से साइन इन करें, फिर निकालें।',
  'production.dispense.sendFailed': 'जवाब नहीं आया। इसे फिर भेजें; यह दो बार नहीं निकाला जाता।',
};
