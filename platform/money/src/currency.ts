/**
 * ISO 4217 currency metadata (technical plan D36).
 *
 * Decimal places are 0, 2 or 3. The table covers the major world currencies
 * and the markets the product ships to. Lookup fails closed: an unknown code
 * throws instead of guessing two decimals.
 */
export type CurrencyDecimals = 0 | 2 | 3;

export interface CurrencyInfo {
  code: string;
  name: string;
  decimals: CurrencyDecimals;
}

const CURRENCY_ROWS: ReadonlyArray<readonly [string, string, CurrencyDecimals]> = [
  ['AED', 'UAE Dirham', 2],
  ['AFN', 'Afghani', 2],
  ['ALL', 'Lek', 2],
  ['AMD', 'Armenian Dram', 2],
  ['ARS', 'Argentine Peso', 2],
  ['AUD', 'Australian Dollar', 2],
  ['AZN', 'Azerbaijan Manat', 2],
  ['BAM', 'Convertible Mark', 2],
  ['BDT', 'Taka', 2],
  ['BGN', 'Bulgarian Lev', 2],
  ['BHD', 'Bahraini Dinar', 3],
  ['BIF', 'Burundi Franc', 0],
  ['BND', 'Brunei Dollar', 2],
  ['BOB', 'Boliviano', 2],
  ['BRL', 'Brazilian Real', 2],
  ['BTN', 'Ngultrum', 2],
  ['BWP', 'Pula', 2],
  ['BYN', 'Belarusian Ruble', 2],
  ['CAD', 'Canadian Dollar', 2],
  ['CHF', 'Swiss Franc', 2],
  ['CLP', 'Chilean Peso', 0],
  ['CNY', 'Yuan Renminbi', 2],
  ['COP', 'Colombian Peso', 2],
  ['CRC', 'Costa Rican Colon', 2],
  ['CZK', 'Czech Koruna', 2],
  ['DJF', 'Djibouti Franc', 0],
  ['DKK', 'Danish Krone', 2],
  ['DOP', 'Dominican Peso', 2],
  ['DZD', 'Algerian Dinar', 2],
  ['EGP', 'Egyptian Pound', 2],
  ['ETB', 'Ethiopian Birr', 2],
  ['EUR', 'Euro', 2],
  ['GBP', 'Pound Sterling', 2],
  ['GEL', 'Lari', 2],
  ['GHS', 'Ghana Cedi', 2],
  ['GNF', 'Guinean Franc', 0],
  ['GTQ', 'Quetzal', 2],
  ['HKD', 'Hong Kong Dollar', 2],
  ['HNL', 'Lempira', 2],
  ['HUF', 'Forint', 2],
  ['IDR', 'Rupiah', 2],
  ['ILS', 'New Israeli Sheqel', 2],
  ['INR', 'Indian Rupee', 2],
  ['IQD', 'Iraqi Dinar', 3],
  ['ISK', 'Iceland Krona', 0],
  ['JOD', 'Jordanian Dinar', 3],
  ['JPY', 'Yen', 0],
  ['KES', 'Kenyan Shilling', 2],
  ['KHR', 'Riel', 2],
  ['KMF', 'Comorian Franc', 0],
  ['KRW', 'Won', 0],
  ['KWD', 'Kuwaiti Dinar', 3],
  ['KZT', 'Tenge', 2],
  ['LAK', 'Lao Kip', 2],
  ['LBP', 'Lebanese Pound', 2],
  ['LKR', 'Sri Lanka Rupee', 2],
  ['LYD', 'Libyan Dinar', 3],
  ['MAD', 'Moroccan Dirham', 2],
  ['MMK', 'Kyat', 2],
  ['MNT', 'Tugrik', 2],
  ['MUR', 'Mauritius Rupee', 2],
  ['MVR', 'Rufiyaa', 2],
  ['MXN', 'Mexican Peso', 2],
  ['MYR', 'Malaysian Ringgit', 2],
  ['MZN', 'Mozambique Metical', 2],
  ['NGN', 'Naira', 2],
  ['NOK', 'Norwegian Krone', 2],
  ['NPR', 'Nepalese Rupee', 2],
  ['NZD', 'New Zealand Dollar', 2],
  ['OMR', 'Rial Omani', 3],
  ['PEN', 'Sol', 2],
  ['PHP', 'Philippine Peso', 2],
  ['PKR', 'Pakistan Rupee', 2],
  ['PLN', 'Zloty', 2],
  ['PYG', 'Guarani', 0],
  ['QAR', 'Qatari Rial', 2],
  ['RON', 'Romanian Leu', 2],
  ['RSD', 'Serbian Dinar', 2],
  ['RUB', 'Russian Ruble', 2],
  ['RWF', 'Rwanda Franc', 0],
  ['SAR', 'Saudi Riyal', 2],
  ['SEK', 'Swedish Krona', 2],
  ['SGD', 'Singapore Dollar', 2],
  ['THB', 'Baht', 2],
  ['TND', 'Tunisian Dinar', 3],
  ['TRY', 'Turkish Lira', 2],
  ['TWD', 'New Taiwan Dollar', 2],
  ['TZS', 'Tanzanian Shilling', 2],
  ['UAH', 'Hryvnia', 2],
  ['UGX', 'Uganda Shilling', 0],
  ['USD', 'US Dollar', 2],
  ['UYU', 'Peso Uruguayo', 2],
  ['UZS', 'Uzbekistan Sum', 2],
  ['VND', 'Dong', 0],
  ['VUV', 'Vatu', 0],
  ['XAF', 'CFA Franc BEAC', 0],
  ['XOF', 'CFA Franc BCEAO', 0],
  ['XPF', 'CFP Franc', 0],
  ['ZAR', 'Rand', 2],
  ['ZMW', 'Zambian Kwacha', 2],
];

export const CURRENCIES: Readonly<Record<string, CurrencyInfo>> = Object.freeze(
  Object.fromEntries(
    CURRENCY_ROWS.map(([code, name, decimals]) => [code, Object.freeze({ code, name, decimals })]),
  ),
);

export const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;

export function isKnownCurrency(code: string): boolean {
  return typeof code === 'string' && Object.hasOwn(CURRENCIES, code);
}

/** Currency metadata. Throws for a malformed or unknown code. */
export function currencyInfo(code: string): CurrencyInfo {
  if (typeof code !== 'string' || !CURRENCY_CODE_PATTERN.test(code)) {
    throw new TypeError(`Currency must be an upper-case ISO 4217 code, received ${String(code)}.`);
  }
  const info = Object.hasOwn(CURRENCIES, code) ? CURRENCIES[code] : undefined;
  if (!info) {
    throw new RangeError(`Unknown currency ${code}. Add it to the currency table before use.`);
  }
  return info;
}

/** Decimal places (0, 2 or 3) the currency allows. Throws for an unknown code. */
export function currencyDecimals(code: string): CurrencyDecimals {
  return currencyInfo(code).decimals;
}
