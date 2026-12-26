import type { Catalogue } from './catalogue';

/** Bengali of the production screens, machine-drafted. Needs native review before go-live. */
export const bnProduction: Catalogue = {
  'production.dispense.title': 'উপকরণ দেওয়া',
  'production.dispense.scanOrder': 'অর্ডার স্ক্যান করুন',
  'production.dispense.scanLot': 'লট স্ক্যান করুন',
  'production.dispense.line': 'লাইন {line}: {item}',
  'production.dispense.toGo': '{quantity} বাকি',
  'production.dispense.limits': '{lower} থেকে {upper} এর মধ্যে',
  'production.dispense.quantity': 'ওজন বা সংখ্যা',
  'production.dispense.confirm': 'উপকরণ দিন',
  'production.dispense.done': '{item} এর {quantity} দেওয়া হয়েছে',
  'production.dispense.order': 'অর্ডার',
  'production.dispense.otherOrder': 'অন্য অর্ডার',
  'production.dispense.chooseStock': 'কোথা থেকে নিচ্ছেন তা বেছে নিন',
  'production.dispense.enterIn': '{unit} এককে লিখুন',
  'production.dispense.quantityInvalid': 'শূন্যের বেশি একটি সংখ্যা লিখুন, যেমন 12.5।',
  'production.dispense.otherItem': '{code}-এ এমন কোনো আইটেম নেই যা এই অর্ডারের এখনও দরকার।',
  'production.dispense.nothingLeft': 'এই শাখায় {code} এর কিছুই বাকি নেই।',
  'production.dispense.orderForbidden':
    'আপনি উৎপাদন অর্ডার দেখতে পারবেন না। আপনার অ্যাডমিনকে বলুন।',
  'production.dispense.locked': 'শেষবার পাঠানোর উত্তর আসেনি। স্ক্যান করার আগে সেটি আবার পাঠান।',
  'production.dispense.orderNotFound': '{number} নম্বরের কোনো খোলা অর্ডার নেই।',
  'production.dispense.forbidden': 'আপনি এই শাখায় উপকরণ দিতে পারবেন না। আপনার অ্যাডমিনকে বলুন।',
  'production.dispense.signedOut': 'আপনার সাইন-ইন শেষ হয়েছে। আবার সাইন ইন করুন, তারপর উপকরণ দিন।',
  'production.dispense.sendFailed': 'উত্তর আসেনি। আবার পাঠান; এটি কখনও দুবার দেওয়া হয় না।',
};
