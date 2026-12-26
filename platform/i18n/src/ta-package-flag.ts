import type { Catalogue } from './catalogue';

/** The Tamil texts for flagging a package while receiving, with its photos. Part of `ta`. */
export const taPackageFlag: Catalogue = {
  'floor.receive.flag.about': '{code} மீதான குறி',
  'floor.receive.flag.why': '{code} இல் என்ன சிக்கல்?',
  'floor.receive.flag.keep': 'குறிக்க வேண்டாம்',
  'floor.receive.flag.sendAgain': 'குறியை மீண்டும் அனுப்பு',
  'floor.receive.flag.forbidden': 'பொதிகளைக் குறிக்க உங்களுக்கு அனுமதி இல்லை',
  'floor.receive.flag.off.noReasons':
    'குறிப்பதற்கான காரணங்கள் அமைக்கப்படவில்லை, அதனால் எதையும் குறிக்க முடியாது',
  'floor.receive.flag.off.noPackage': 'முதலில் பொதியை ஸ்கேன் செய்யவும்',
  'floor.receive.flag.off.reasonsLoading': 'குறிப்பதற்கான காரணங்கள் படிக்கப்படுகின்றன',
  'floor.receive.flag.off.reasonsFailed': 'குறிப்பதற்கான காரணங்களைப் படிக்க முடியவில்லை',
  'floor.receive.flag.off.unanswered':
    'ஒரு குறிக்கு இன்னும் பதில் வரவில்லை. முதலில் அதை மீண்டும் அனுப்பவும்.',
  'floor.receive.flag.send': 'குறியை அனுப்பு',
  'floor.receive.flag.sending': 'அனுப்பப்படுகிறது. முடியும் வரை இந்தத் திரையிலேயே இருக்கவும்.',
  'floor.receive.flag.photo': 'புகைப்படம் {number}',
  'floor.receive.flag.photoCount': 'புகைப்படங்கள்: {count}',
  'floor.receive.flag.photoAdd': 'புகைப்படம் சேர்',
  'floor.receive.flag.photoTake': 'புகைப்படம் எடு',
  'floor.receive.flag.photoClose': 'கேமராவை மூடு',
  'floor.receive.flag.photoRemove': 'நீக்க அழுத்தவும்',
  'floor.receive.flag.photoRefused':
    'செயலி கேமராவைப் பயன்படுத்த முடியாது. புகைப்படம் இல்லாமலே குறியை அனுப்பலாம்.',
  'floor.receive.flag.photoNotTaken': 'புகைப்படம் எடுக்க முடியவில்லை. மீண்டும் முயற்சிக்கவும்.',
  'floor.receive.flag.photoFailed':
    'புகைப்படம் {number} ஐ அனுப்ப முடியவில்லை, அதனால் இன்னும் எதுவும் குறிக்கப்படவில்லை. குறியை மீண்டும் அனுப்பவும், அல்லது முதலில் புகைப்படத்தை நீக்கவும்.',
  'floor.receive.flag.photoTooLarge':
    'புகைப்படம் {number} மிகப் பெரியது, அதனால் இன்னும் எதுவும் குறிக்கப்படவில்லை. அதை நீக்கி வேறொன்றை எடுக்கவும்.',
  'floor.receive.flag.off.started': 'முதலில் திறந்த குறியை அனுப்பவும் அல்லது கைவிடவும்',
  'floor.receive.flag.off.photosFull': 'இந்தக் குறியில் மேலும் புகைப்படங்கள் சேர்க்க முடியாது',
  'floor.receive.flag.off.cameraStarting': 'கேமரா தொடங்குகிறது',
  'floor.receive.flag.off.taking': 'புகைப்படம் எடுக்கப்படுகிறது',
};
