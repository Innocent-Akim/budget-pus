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
    
    // Utiliser les trials NATIFS de Stripe
    // 1. Prix normal de l'abonnement mensuel (20$ par défaut)
    const normalPrice = monthlyPrice;
    
    // 2. Log pour debug
    console.log(`💰 Devise détectée: ${detectedCurrency.toUpperCase()}`);
    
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
              description: trialPrice > 0 
                ? `Essai de ${trialDurationDays} jour(s) pour ${getCurrencySymbol(detectedCurrency)}${(trialPrice / 100).toFixed(2)}. Après l'essai, abonnement mensuel à ${getCurrencySymbol(detectedCurrency)}${(normalPrice / 100).toFixed(2)}/mois.`
                : `Essai gratuit de ${trialDurationDays} jour(s). Après l'essai, abonnement mensuel à ${getCurrencySymbol(detectedCurrency)}${(normalPrice / 100).toFixed(2)}/mois.`
            },
            unit_amount: normalPrice, 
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
          trial_price: trialPrice.toString(),
          trial_duration_days: trialDurationDays.toString(),
          monthly_price: normalPrice.toString(),
          currency: detectedCurrency, // Sauvegarder la devise utilisée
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

