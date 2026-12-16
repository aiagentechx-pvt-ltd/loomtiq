import { Button } from '../components/controls';

const scriptSamples = [
  {
    language: 'si',
    label: 'ගබඩාව තෝරන්න',
    cell: 'ගබඩාවට භාණ්ඩ ලැබීම සටහන් කිරීම සඳහා ඇණවුම් අංකය ඇතුළත් කරන්න',
  },
  {
    language: 'ta',
    label: 'கிடங்கைத் தேர்ந்தெடுக்கவும்',
    cell: 'கிடங்கில் பொருட்கள் பெறப்பட்டதைப் பதிவு செய்ய ஆர்டர் எண்ணை உள்ளிடவும்',
  },
  {
    language: 'bn',
    label: 'গুদাম নির্বাচন করুন',
    cell: 'গুদামে পণ্য গ্রহণ নথিভুক্ত করতে অর্ডার নম্বর লিখুন',
  },
  {
    language: 'hi',
    label: 'गोदाम चुनें',
    cell: 'गोदाम में माल की प्राप्ति दर्ज करने के लिए ऑर्डर नंबर दर्ज करें',
  },
] as const;

/** A label, a button and a cut table cell in each of the four scripts, for the font stack story. */
export function ScriptSamples() {
  return (
    <table style={{ tableLayout: 'fixed', width: 480 }}>
      <tbody>
        {scriptSamples.map((sample) => (
          <tr key={sample.language} lang={sample.language}>
            <th scope="row">{sample.label}</th>
            <td>
              <Button>{sample.label}</Button>
            </td>
            <td>
              <span className="lq-truncate">{sample.cell}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
