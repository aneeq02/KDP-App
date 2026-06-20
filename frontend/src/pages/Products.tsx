
import { stripeProducts } from '../stripe-config'
import { ProductCard } from '../components/ProductCard'
import { SubscriptionStatus } from '../components/SubscriptionStatus'
import { useAuth } from '../hooks/useAuth'

export function Products() {
  const { user } = useAuth()

  return (
    <div className="min-h-screen bg-gray-50 py-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-12">
          <h1 className="text-4xl font-extrabold text-gray-900 sm:text-5xl">
            Our Products
          </h1>
          <p className="mt-4 text-xl text-gray-600">
            Choose the perfect solution for your needs
          </p>
        </div>

        {user && (
          <div className="mb-8">
            <SubscriptionStatus />
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {stripeProducts.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      </div>
    </div>
  )
}