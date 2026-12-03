import Stripe from "stripe";
let client:Stripe|undefined;
export function getStripeClient(){
 const secret=process.env.STRIPE_SECRET_KEY;
 if(!secret)throw new Error("STRIPE_NOT_CONFIGURED");
 client??=new Stripe(secret);
 return client;
}