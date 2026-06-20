
import { Link } from 'react-router-dom'
import { Button } from '../components/ui/Button'
import { Alert } from '../components/ui/Alert'

export function Success() {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-4 shadow sm:rounded-lg sm:px-10">
          <div className="text-center">
            <div className="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-green-100 mb-4">
              <svg
                className="h-6 w-6 text-green-600"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M5 13l4 4L19 7"
                />
              </svg>
            </div>
            
            <h2 className="text-2xl font-extrabold text-gray-900 mb-4">
              Payment Successful!
            </h2>
            
            <Alert variant="success" className="mb-6">
              Your payment has been processed successfully. You should receive a confirmation email shortly.
            </Alert>
            
            <div className="space-y-3">
              <Link to="/products" className="block">
                <Button className="w-full">
                  View Products
                </Button>
              </Link>
              
              <Link to="/" className="block">
                <Button variant="outline" className="w-full">
                  Go to Home
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}