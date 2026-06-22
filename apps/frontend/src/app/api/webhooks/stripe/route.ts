import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { headers } from "next/headers";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: "2025-10-29.clover",
});

const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET!;

// Fonction helper pour obtenir le symbole de devise (même que dans payment/route.ts)
function getCurrencySymbol(currency: string): string {
  const symbols: Record<string, string> = {
    'usd': '$', 'eur': '€', 'gbp': '£', 'jpy': '¥', 'cny': '¥',
    'cad': 'C$', 'aud': 'A$', 'chf': 'CHF', 'sek': 'kr', 'nok': 'kr',
    'dkk': 'kr', 'pln': 'zł', 'czk': 'Kč', 'huf': 'Ft', 'brl': 'R$',
    'inr': '₹', 'krw': '₩', 'sgd': 'S$', 'hkd': 'HK$', 'twd': 'NT$',
    'thb': '฿', 'myr': 'RM', 'idr': 'Rp', 'php': '₱', 'vnd': '₫',
    'zar': 'R', 'aed': 'د.إ', 'sar': '﷼', 'ils': '₪', 'try': '₺',
  };
  return symbols[currency.toLowerCase()] || currency.toUpperCase();
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.text();
    const signature = (await headers()).get("stripe-signature");

    if (!signature) {
      return NextResponse.json(
        { error: "No signature" },
        { status: 400 }
      );
    }

    let event: Stripe.Event;

    try {
      event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
    } catch (err) {
      console.error("Webhook signature verification failed:", err);
      return NextResponse.json(
        { error: "Webhook signature verification failed" },
        { status: 400 }
      );
    }

    // Fonction helper pour gérer les frais d'essai payants
    // Si l'essai a un prix (ex: 1$ pour 3 jours), on facture immédiatement
    const handleTrialPayment = async (subscription: Stripe.Subscription, customerId: string) => {
      try {
        // Récupérer la devise depuis les métadonnées de l'abonnement
        const currency = subscription.metadata?.currency?.toLowerCase() || 'usd';
        
        // Utiliser le prix converti dans la devise correcte (priorité)
        // Sinon utiliser le prix USD et convertir
        let trialPrice = parseInt(subscription.metadata?.trial_price || "0");
        
        // Si le prix est 0 mais qu'il y a un prix USD, c'est qu'il faut convertir
        if (trialPrice === 0 && subscription.metadata?.trial_price_usd) {
          // Convertir depuis USD vers la devise de l'abonnement
          const trialPriceUSD = parseInt(subscription.metadata.trial_price_usd);
          const exchangeRate = parseFloat(subscription.metadata?.exchange_rate || "1.0");
          
          if (currency === 'usd') {
            trialPrice = trialPriceUSD;
          } else {
            // Conversion simple: prix USD * taux de change
            trialPrice = Math.round(trialPriceUSD * exchangeRate);
          }
        }
        
        // Si l'essai est gratuit, rien à faire
        if (trialPrice === 0) {
          console.log(`ℹ️  Essai gratuit pour l'abonnement ${subscription.id}, pas de facturation immédiate`);
          return;
        }

        // Si l'essai est payant, créer un invoice item et facturer immédiatement
        if (trialPrice > 0) {
          // 1. Créer l'invoice item pour les frais d'essai avec la devise correcte
          const invoiceItem = await stripe.invoiceItems.create({
            customer: customerId,
            amount: trialPrice,
            currency: currency,
            description: `Frais d'essai - ${subscription.metadata?.trial_duration_days || "3"} jour(s)`,
          });

          const currencySymbol = getCurrencySymbol(currency);
          console.log(`📝 Invoice item créé: ${invoiceItem.id} pour ${currencySymbol}${(trialPrice / 100).toFixed(2)} (${currency.toUpperCase()})`);

          // 2. Attendre que l'invoice item soit disponible dans le système Stripe
          await new Promise(resolve => setTimeout(resolve, 1500));

          // 3. Vérifier que l'invoice item existe bien et est en attente
          const pendingItems = await stripe.invoiceItems.list({
            customer: customerId,
            pending: true,
          });

          console.log("Pending items:", pendingItems);

          const foundItem = pendingItems.data.find(item => item.id === invoiceItem.id);
          if (!foundItem) {
            console.error(`❌ Invoice item ${invoiceItem.id} non trouvé dans les items en attente`);
            return;
          }

          console.log(`✅ Invoice item confirmé en attente: ${foundItem.id}, montant: $${(foundItem.amount / 100).toFixed(2)}`);

          // 4. Créer l'invoice qui inclura automatiquement tous les invoice items en attente
          const invoice = await stripe.invoices.create({
            customer: customerId,
            auto_advance: false,
            collection_method: "charge_automatically",
          });
  
          console.log(`📄 Invoice créée: ${invoice.id}, montant initial: $${(invoice.amount_due / 100).toFixed(2)}`);
          // 5. Vérifier que l'invoice contient bien l'item avant de finaliser
            if (invoice.amount_due === 0 || invoice.lines.data.length === 0) {
            // Si l'invoice est vide, récupérer l'invoice pour voir si elle s'est mise à jour
            await new Promise(resolve => setTimeout(resolve, 1000));
            const updatedInvoice = await stripe.invoices.retrieve(invoice.id, {expand: ["lines.data"]});
            console.log(`📄 Invoice récupérée: ${updatedInvoice.id}, montant: $${(updatedInvoice.amount_due / 100).toFixed(2)}, lignes: ${updatedInvoice.lines.data}`);
            
            if (updatedInvoice.amount_due > 0) {
              // L'invoice a maintenant des items, finaliser et payer
              const finalizedInvoice = await stripe.invoices.finalizeInvoice(updatedInvoice.id);
              if (finalizedInvoice.status === 'open') {
                await stripe.invoices.pay(finalizedInvoice.id);
                console.log(`✅ Frais d'essai de $${(trialPrice / 100).toFixed(2)} facturés et payés (Invoice: ${finalizedInvoice.id})`);
              }
            } else {
              console.error(`❌ Invoice ${updatedInvoice.id} toujours vide. Invoice item existe: ${foundItem.id}`);
            }
          } else {
            // L'invoice a déjà les items, finaliser et payer
            const finalizedInvoice = await stripe.invoices.finalizeInvoice(invoice.id);
            if (finalizedInvoice.status === 'open') {
              const paidInvoice = await stripe.invoices.pay(finalizedInvoice.id);
              console.log(`✅ Frais d'essai de $${(trialPrice / 100).toFixed(2)} facturés et payés immédiatement (Invoice: ${paidInvoice.id})`);
            } else if (finalizedInvoice.status === 'paid') {
              console.log(`✅ Frais d'essai de $${(trialPrice / 100).toFixed(2)} payés automatiquement (Invoice: ${finalizedInvoice.id})`);
            }
          }
        }
      } catch (error) {
        console.error(`❌ Erreur lors de la facturation des frais d'essai:`, error);
        // Ne pas faire échouer le webhook si la facturation d'essai échoue
      }
    };

    // Gérer l'événement checkout.session.completed
    // C'est ici qu'on facture les frais d'essai si l'essai est payant
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      
      if (session.mode === "subscription" && session.subscription && session.customer) {
        const subscriptionId = typeof session.subscription === "string" 
          ? session.subscription 
          : session.subscription.id;
        
        const customerId = typeof session.customer === "string"
          ? session.customer
          : session.customer.id;

        // Récupérer l'abonnement pour vérifier les métadonnées
        const subscription = await stripe.subscriptions.retrieve(subscriptionId);
        
        // Si c'est un essai payant, facturer immédiatement les frais d'essai
        if (subscription.metadata?.is_trial === "true") {
          await handleTrialPayment(subscription, customerId);
          // IMPORTANT: L'abonnement continuera automatiquement avec le prix normal
          // après la période d'essai grâce à trial_period_days natif de Stripe
          console.log(`✅ Essai configuré pour l'abonnement ${subscriptionId}. Après ${subscription.metadata?.trial_duration_days || "3"} jours, passage automatique à $${(parseInt(subscription.metadata?.monthly_price || "2000") / 100).toFixed(2)}/mois`);
        }
      }
    }

    // Gérer l'événement customer.subscription.trial_will_end
    // C'est envoyé 3 jours avant la fin de l'essai (on peut notifier l'utilisateur)
    if (event.type === "customer.subscription.trial_will_end") {
      const subscription = event.data.object as Stripe.Subscription;
      console.log(`⚠️  L'essai pour l'abonnement ${subscription.id} se termine bientôt. L'abonnement continuera automatiquement.`);
    }

    // Gérer l'événement customer.subscription.updated
    // Quand l'abonnement passe de trial à actif (facturation normale commence)
    if (event.type === "customer.subscription.updated") {
      const subscription = event.data.object as Stripe.Subscription;
      if (subscription.status === "active" && subscription.trial_end && subscription.trial_end < Math.floor(Date.now() / 1000)) {
        console.log(`✅ L'essai pour l'abonnement ${subscription.id} est terminé. L'abonnement normal a commencé.`);
        // Ici, vous pouvez ajouter la logique pour ajouter l'item au directory
      }
    }

    // Gérer l'annulation de l'abonnement
    // Si l'utilisateur annule, retirer l'item du directory
    if (event.type === "customer.subscription.deleted") {
      const subscription = event.data.object as Stripe.Subscription;
      console.log(`🗑️  Abonnement ${subscription.id} annulé. L'item doit être retiré du directory.`);
      // Ici, vous pouvez ajouter la logique pour retirer l'item du directory
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("Webhook error:", error);
    return NextResponse.json(
      { error: "Webhook handler failed" },
      { status: 500 }
    );
  }
}

