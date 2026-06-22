import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";

// Mapping des pays/continents vers les devises
const countryToCurrency: Record<string, string> = {
  // Europe
  'FR': 'eur', 'DE': 'eur', 'IT': 'eur', 'ES': 'eur', 'NL': 'eur',
  'BE': 'eur', 'AT': 'eur', 'PT': 'eur', 'IE': 'eur', 'FI': 'eur',
  'GR': 'eur', 'LU': 'eur', 'PL': 'pln', 'CZ': 'czk', 'HU': 'huf',
  'SE': 'sek', 'DK': 'dkk', 'NO': 'nok', 'CH': 'chf', 'GB': 'gbp',
  
  // Amériques
  'US': 'usd', 'CA': 'cad', 'MX': 'mxn', 'BR': 'brl', 'AR': 'ars',
  'CL': 'clp', 'CO': 'cop', 'PE': 'pen',
  
  // Asie
  'JP': 'jpy', 'CN': 'cny', 'IN': 'inr', 'KR': 'krw', 'SG': 'sgd',
  'HK': 'hkd', 'TW': 'twd', 'TH': 'thb', 'MY': 'myr', 'ID': 'idr',
  'PH': 'php', 'VN': 'vnd',
  
  // Océanie
  'AU': 'aud', 'NZ': 'nzd',
  
  // Afrique
  'ZA': 'zar', 'EG': 'egp', 'NG': 'ngn', 'KE': 'kes',
  
  // Moyen-Orient
  'AE': 'aed', 'SA': 'sar', 'IL': 'ils', 'TR': 'try',
};

// Mapping des continents vers les devises (fallback)
const continentToCurrency: Record<string, string> = {
  'NA': 'usd', // Amérique du Nord
  'SA': 'usd', // Amérique du Sud
  'EU': 'eur', // Europe
  'AS': 'usd', // Asie (par défaut USD, mais peut être surchargé)
  'OC': 'aud', // Océanie
  'AF': 'usd', // Afrique
};

// Fonction pour obtenir le symbole de devise
function getCurrencySymbol(currency: string): string {
  const symbols: Record<string, string> = {
    'usd': '$',
    'eur': '€',
    'gbp': '£',
    'jpy': '¥',
    'cny': '¥',
    'cad': 'C$',
    'aud': 'A$',
    'chf': 'CHF',
    'sek': 'kr',
    'nok': 'kr',
    'dkk': 'kr',
    'pln': 'zł',
    'czk': 'Kč',
    'huf': 'Ft',
    'brl': 'R$',
    'inr': '₹',
    'krw': '₩',
    'sgd': 'S$',
    'hkd': 'HK$',
    'twd': 'NT$',
    'thb': '฿',
    'myr': 'RM',
    'idr': 'Rp',
    'php': '₱',
    'vnd': '₫',
    'zar': 'R',
    'aed': 'د.إ',
    'sar': '﷼',
    'ils': '₪',
    'try': '₺',
    'mxn': '$',
    'ars': '$',
    'clp': '$',
    'cop': '$',
    'pen': 'S/',
    'ngn': '₦',
    'kes': 'KSh',
    'egp': 'E£',
  };
  return symbols[currency.toLowerCase()] || currency.toUpperCase();
}

// Taux de change par rapport à USD (base) - Fallback en cas d'erreur API
const fallbackExchangeRates: Record<string, number> = {
  'usd': 1.0,      'eur': 0.92,    'gbp': 0.79,    'jpy': 150.0,   'cny': 7.25,
  'cad': 1.36,    'aud': 1.52,    'chf': 0.89,    'sek': 10.5,    'nok': 10.8,
  'dkk': 6.85,    'pln': 4.02,    'czk': 22.5,    'huf': 360.0,   'brl': 5.05,
  'inr': 83.0,    'krw': 1340.0,  'sgd': 1.35,    'hkd': 7.82,    'twd': 32.0,
  'thb': 35.5,    'myr': 4.75,    'idr': 15800.0, 'php': 56.0,    'vnd': 24500.0,
  'zar': 18.5,    'aed': 3.67,    'sar': 3.75,    'ils': 3.65,    'try': 32.0,
  'mxn': 17.0,    'ars': 850.0,   'clp': 950.0,   'cop': 3900.0,  'pen': 3.75,
  'ngn': 1400.0,  'kes': 130.0,   'egp': 50.0,    'nzd': 1.64,
};

// Cache pour les taux de change (mis à jour une fois par jour)
let cachedRates: Record<string, number> | null = null;
let cacheTimestamp: number = 0;
const CACHE_DURATION = 24 * 60 * 60 * 1000; // 24 heures en millisecondes



// Fonction pour récupérer les taux de change en temps réel depuis l'API
async function fetchExchangeRates(): Promise<Record<string, number>> {
  try {
    // Utiliser exchangerate-api.com (gratuit, pas besoin de clé API pour le plan de base)
    const apiUrl = `https://api.exchangerate-api.com/v4/latest/USD`;
    
    const response = await fetch(apiUrl, {
      next: { revalidate: 3600 }, // Cache pendant 1 heure côté Next.js
    });

    if (!response.ok) {
      console.warn('⚠️  Erreur API taux de change, utilisation des taux de fallback');
      return fallbackExchangeRates;
    }

    const data = await response.json();
    const rates: Record<string, number> = { 'usd': 1.0 };

    // Extraire les devises supportées
    Object.keys(fallbackExchangeRates).forEach(currency => {
      const currencyUpper = currency.toUpperCase();
      if (data.rates && data.rates[currencyUpper]) {
        rates[currency] = data.rates[currencyUpper];
      } else {
        // Si la devise n'est pas disponible, utiliser le fallback
        rates[currency] = fallbackExchangeRates[currency];
      }
    });

    console.log(`✅ Taux de change récupérés depuis l'API pour ${Object.keys(rates).length} devises`);
    return rates;

  } catch (error) {
    console.error('❌ Erreur lors de la récupération des taux de change:', error);
    console.warn('⚠️  Utilisation des taux de fallback');
    return fallbackExchangeRates;
  }
}

// Fonction pour obtenir les taux de change (avec cache)
async function getExchangeRates(): Promise<Record<string, number>> {
  const now = Date.now();
  
  // Vérifier si le cache est valide
  if (cachedRates && (now - cacheTimestamp) < CACHE_DURATION) {
    return cachedRates;
  }

  // Récupérer les nouveaux taux
  cachedRates = await fetchExchangeRates();
  cacheTimestamp = now;
  
  return cachedRates;
}

// Fonction pour convertir un montant depuis USD vers une autre devise
// Les montants sont en "plus petite unité monétaire" (centimes pour USD, yens pour JPY, etc.)
async function convertAmount(amountInSmallestUnit: number, fromCurrency: string, toCurrency: string): Promise<number> {
  // Récupérer les taux de change actuels
  const exchangeRates = await getExchangeRates();
  // Normaliser les devises
  const from = fromCurrency.toLowerCase();
  const to = toCurrency.toLowerCase();

  // Si même devise, retourner tel quel
  if (from === to) {
    return amountInSmallestUnit;
  }

  // Convertir le montant en unité standard (dollars pour USD, euros pour EUR, etc.)
  const fromDecimalPlaces = getCurrencyDecimalPlaces(from);
  const toDecimalPlaces = getCurrencyDecimalPlaces(to);
  
  // Montant en unité standard (ex: 2000 cents USD = 20 USD)
  const amountInStandardUnit = fromDecimalPlaces === 0 
    ? amountInSmallestUnit 
    : amountInSmallestUnit / 100;

  // Si on convertit depuis USD
  if (from === 'usd') {
    const rate = exchangeRates[to] || 1.0;
    const convertedAmount = amountInStandardUnit * rate;
    
    // Retourner en plus petite unité monétaire de la devise cible
    return toDecimalPlaces === 0 
      ? Math.round(convertedAmount)
      : Math.round(convertedAmount * 100);
  }

  // Si on convertit vers USD
  if (to === 'usd') {
    const rate = exchangeRates[from] || 1.0;
    const amountInUSD = amountInStandardUnit / rate;
    return Math.round(amountInUSD * 100); // Retourner en centimes USD
  }

  // Conversion entre deux devises non-USD
  // Étape 1: Convertir vers USD
  const rateFrom = exchangeRates[from] || 1.0;
  const amountInUSD = amountInStandardUnit / rateFrom;
  
  // Étape 2: Convertir depuis USD vers la devise cible
  const rateTo = exchangeRates[to] || 1.0;
  const convertedAmount = amountInUSD * rateTo;
  
  // Retourner en plus petite unité monétaire de la devise cible
  return toDecimalPlaces === 0 
    ? Math.round(convertedAmount)
    : Math.round(convertedAmount * 100);
}

// Fonction pour obtenir le nombre de décimales selon la devise
// Certaines devises n'utilisent pas de centimes (JPY, KRW, etc.)
function getCurrencyDecimalPlaces(currency: string): number {
  const zeroDecimalCurrencies = ['jpy', 'krw', 'vnd', 'clp', 'idr'];
  return zeroDecimalCurrencies.includes(currency.toLowerCase()) ? 0 : 2;
}

// Fonction pour formater le montant selon la devise
function formatAmountForCurrency(amount: number, currency: string): number {
  const decimalPlaces = getCurrencyDecimalPlaces(currency);
  
  if (decimalPlaces === 0) {
    // Pour les devises sans centimes, retourner le montant tel quel
    // (par exemple, 1000 = 1000 JPY, pas 10.00 JPY)
    return amount;
  }
  
  // Pour les devises avec centimes, retourner en centimes
  // (par exemple, 2000 = 20.00 USD)
  return amount;
}

// Fonction pour obtenir la locale selon la devise
function getLocaleFromCurrency(currency: string): string {
  const currencyToLocale: Record<string, string> = {
    'usd': 'en',
    'eur': 'fr',
    'gbp': 'en-GB',
    'jpy': 'ja',
    'cny': 'zh',
    'cad': 'en-CA',
    'aud': 'en-AU',
    'chf': 'de-CH',
    'sek': 'sv',
    'nok': 'no',
    'dkk': 'da',
    'pln': 'pl',
    'czk': 'cs',
    'huf': 'hu',
    'brl': 'pt-BR',
    'inr': 'en-IN',
    'krw': 'ko',
    'sgd': 'en-SG',
    'hkd': 'en-HK',
    'twd': 'zh-TW',
    'thb': 'th',
    'myr': 'ms',
    'idr': 'id',
    'php': 'en-PH',
    'vnd': 'vi',
    'zar': 'en-ZA',
    'aed': 'ar',
    'sar': 'ar',
    'ils': 'he',
    'try': 'tr',
    'mxn': 'es-MX',
    'ars': 'es-AR',
    'clp': 'es-CL',
    'cop': 'es-CO',
    'pen': 'es-PE',
    'ngn': 'en-NG',
    'kes': 'en-KE',
    'egp': 'ar-EG',
  };
  return currencyToLocale[currency.toLowerCase()] || 'auto';
}

// Fonction pour détecter la devise depuis la requête
function detectCurrency(req: NextRequest, currencyFromClient?: string): string {
  // 1. Priorité: devise envoyée par le client (depuis le navigateur)
  if (currencyFromClient && currencyFromClient.length === 3) {
    return currencyFromClient.toLowerCase();
  }

  // 2. Détecter depuis les headers (Cloudflare/Vercel)
  const countryCode = 
    req.headers.get('cf-ipcountry') || // Cloudflare
    req.headers.get('x-vercel-ip-country') || // Vercel
    req.headers.get('x-country-code'); // Custom header

  if (countryCode && countryToCurrency[countryCode.toUpperCase()]) {
    return countryToCurrency[countryCode.toUpperCase()];
  }

  // 3. Détecter depuis Accept-Language (approximation)
  const acceptLanguage = req.headers.get('accept-language');
  if (acceptLanguage) {
    const lang = acceptLanguage.split(',')[0].split('-')[1];
    if (lang) {
      const country = lang.toUpperCase();
      if (countryToCurrency[country]) {
        return countryToCurrency[country];
      }
    }
  }

  // 4. Fallback: USD par défaut
  return 'usd';
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      trialPrice = 200,      
      trialDurationDays = 3,  
      monthlyPrice = 2000,   
      userId,
      currency, // Devise envoyée depuis le client (détectée par le navigateur)
    } = body;

    // Détecter la devise automatiquement
    const detectedCurrency = detectCurrency(req, currency);

    // Check for required environment variables
    if (!process.env.STRIPE_SECRET_KEY) {
      console.error("STRIPE_SECRET_KEY is not set");
      return NextResponse.json(
        { error: "Payment service is not configured. Please contact support." },
        { status: 500 }
      );
    }

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: "2025-10-29.clover",
    });

    const frontendUrl = process.env.NEXT_PUBLIC_FRONTEND_URL || "http://localhost:4002";
    
    // CONVERSION DES MONTANTS SELON LA DEVISE
    // Les prix sont reçus en USD (par défaut)
    // On doit les convertir vers la devise détectée
    
    // 1. Récupérer les taux de change du jour
    const exchangeRates = await getExchangeRates();
    const currentExchangeRate = exchangeRates[detectedCurrency] || 1.0;
    
    // 2. Convertir le prix d'essai (en cents USD -> devise cible)
    const trialPriceConverted = await convertAmount(trialPrice, 'usd', detectedCurrency);
    
    // 3. Convertir le prix mensuel (en cents USD -> devise cible)
    const monthlyPriceConverted = await convertAmount(monthlyPrice, 'usd', detectedCurrency);
    
    // 4. Formater les montants selon les règles de la devise
    const trialPriceFormatted = formatAmountForCurrency(trialPriceConverted, detectedCurrency);
    const monthlyPriceFormatted = formatAmountForCurrency(monthlyPriceConverted, detectedCurrency);
    
    // 5. Log pour debug
    console.log(`💰 Devise détectée: ${detectedCurrency.toUpperCase()}`);
    console.log(`💱 Taux de change actuel: 1 USD = ${currentExchangeRate.toFixed(4)} ${detectedCurrency.toUpperCase()}`);
    console.log(`📊 Conversion: $${(trialPrice / 100).toFixed(2)} USD = ${getCurrencySymbol(detectedCurrency)}${(trialPriceFormatted / (getCurrencyDecimalPlaces(detectedCurrency) === 0 ? 1 : 100)).toFixed(getCurrencyDecimalPlaces(detectedCurrency))} ${detectedCurrency.toUpperCase()}`);
    console.log(`📊 Conversion: $${(monthlyPrice / 100).toFixed(2)} USD = ${getCurrencySymbol(detectedCurrency)}${(monthlyPriceFormatted / (getCurrencyDecimalPlaces(detectedCurrency) === 0 ? 1 : 100)).toFixed(getCurrencyDecimalPlaces(detectedCurrency))} ${detectedCurrency.toUpperCase()}`);
    
    // 3. Créer la session avec trial_period_days (support natif de Stripe)
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      customer_email: "test@test.com",
      line_items: [
        {
          price_data: {
            currency: detectedCurrency,
            product_data: { 
              name: "Abonnement avec essai",
              description: trialPriceFormatted > 0 
                ? `Essai de ${trialDurationDays} jour(s) pour ${getCurrencySymbol(detectedCurrency)}${(trialPriceFormatted / (getCurrencyDecimalPlaces(detectedCurrency) === 0 ? 1 : 100)).toFixed(getCurrencyDecimalPlaces(detectedCurrency))}. Après l'essai, abonnement mensuel à ${getCurrencySymbol(detectedCurrency)}${(monthlyPriceFormatted / (getCurrencyDecimalPlaces(detectedCurrency) === 0 ? 1 : 100)).toFixed(getCurrencyDecimalPlaces(detectedCurrency))}/mois.`
                : `Essai gratuit de ${trialDurationDays} jour(s). Après l'essai, abonnement mensuel à ${getCurrencySymbol(detectedCurrency)}${(monthlyPriceFormatted / (getCurrencyDecimalPlaces(detectedCurrency) === 0 ? 1 : 100)).toFixed(getCurrencyDecimalPlaces(detectedCurrency))}/mois.`
            },
            unit_amount: monthlyPriceFormatted, // Utiliser le prix converti 
            recurring: {
              interval: "month", 
            },
          },
          quantity: 1,
        },
      ],
      subscription_data: {
        trial_period_days: trialDurationDays,
        metadata: {
          userId: userId || "123",
          subscription_type: "trial",
          is_trial: "true",
          trial_price: trialPriceFormatted.toString(), // Prix converti
          trial_price_usd: trialPrice.toString(), // Prix original en USD pour référence
          monthly_price: monthlyPriceFormatted.toString(), // Prix converti
          monthly_price_usd: monthlyPrice.toString(), // Prix original en USD pour référence
          trial_duration_days: trialDurationDays.toString(),
          currency: detectedCurrency, // Sauvegarder la devise utilisée
          exchange_rate: currentExchangeRate.toString(), // Taux de change utilisé (du jour)
          exchange_rate_date: new Date().toISOString().split('T')[0], // Date du taux
        },
      },
      // Si l'essai est payant, on ajoutera les frais d'essai via le webhook
      mode: "subscription",
      locale: getLocaleFromCurrency(detectedCurrency) as any, // Définir la langue selon la devise
      success_url: `${frontendUrl}/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${frontendUrl}/cancel`,
    });

    // Si l'essai est payant, on stocke le prix d'essai pour le webhook
    if (trialPrice > 0) {
    
    }

    return NextResponse.json({ session });
  } catch (error) {
    console.error("Payment creation error:", error);
    
    const errorMessage = process.env.NODE_ENV === "development" && error instanceof Error
      ? error.message
      : "Failed to create payment session";
    
    return NextResponse.json(
      { error: errorMessage },
      { status: 500 }
    );
  }
}

