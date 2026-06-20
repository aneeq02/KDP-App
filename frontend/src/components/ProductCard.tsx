import { useState } from 'react'
import { StripeProduct } from '../stripe-config'
import { createCheckoutSession } from '../services/stripe'
import { Button } from './ui/Button'
import { Alert } from './ui/Alert'

interface ProductCardProps {
  product: StripeProduct
}

export function ProductCard({ product }: ProductCardProps) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handlePurchase = async () => {
    setLoading(true)
    setError('')

    try {
      const { url } = await createCheckoutSession({
        priceId: product.priceId,
        mode: product.mode
      })

      if (url) {
        const win = window.open(url, '_blank')
        if (!win) window.location.assign(url)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start checkout')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="bg-white rounded-lg shadow-md p-6 border border-gray-200">
      <h3 className="text-xl font-semibold text-gray-900 mb-3">
        {product.name}
      </h3>
      
      <p className="text-gray-600 mb-4 leading-relaxed">
        {product.description}
      </p>
      
      <div className="flex items-center justify-between mb-4">
        <div className="text-2xl font-bold text-gray-900">
          {product.currency === 'CAD' ? 'C$' : '$'}{product.price.toFixed(2)}
        </div>
        <div className="text-sm text-gray-500 capitalize">
          {product.mode === 'payment' ? 'One-time' : 'Subscription'}
        </div>
      </div>

      {error && (
        <Alert variant="error" className="mb-4">
          {error}
        </Alert>
      )}
      
      <Button
        onClick={handlePurchase}
        loading={loading}
        className="w-full"
      >
        {product.mode === 'payment' ? 'Buy Now' : 'Subscribe'}
      </Button>
    </div>
  )
}