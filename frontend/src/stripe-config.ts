export interface StripeProduct {
  id: string;
  priceId: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  mode: 'payment' | 'subscription';
}

export const stripeProducts: StripeProduct[] = [
  {
    id: 'prod_UcHwm19dhiLun1',
    priceId: 'price_1Td3MJH8exrImbaP61awZ49b',
    name: 'KDP Made Easy by Grandma Mac',
    description: 'A step by step guide that helps beginners publish their first book on Amazon KDP. Written in plain English with simple instructions and screenshots.',
    price: 59.00,
    currency: 'CAD',
    mode: 'payment'
  }
];

export function getProductByPriceId(priceId: string): StripeProduct | undefined {
  return stripeProducts.find(product => product.priceId === priceId);
}

export function getProductById(id: string): StripeProduct | undefined {
  return stripeProducts.find(product => product.id === id);
}