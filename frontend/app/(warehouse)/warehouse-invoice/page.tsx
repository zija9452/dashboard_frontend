'use client';

import React, { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import { useToast } from '@/components/ui/Toast';
import Swal from 'sweetalert2';
import { useRouter } from 'next/navigation';
import { searchProducts } from '@/lib/productSearch';

// Print styles - only print modal content
const printStyles = `
  @media print {
    body {
      visibility: hidden;
    }
    body * {
      visibility: hidden;
    }
    /* Show the modal container and printable report */
    .print-modal-container,
    .print-modal-container * {
      visibility: visible !important;
    }
    .print-modal-container {
      position: absolute !important;
      inset: 0 !important;
      background: white !important;
      padding: 0 !important;
      margin: 0 !important;
    }
    /* Show only the printable report content */
    #printable-report {
      position: absolute;
      left: 0;
      top: 0;
      width: 100%;
      padding: 0;
      margin: 0;
      background: white;
    }
    #printable-report * {
      visibility: visible !important;
    }
    /* Hide only the sticky header bar (buttons) */
    #printable-report .sticky {
      display: none !important;
    }
    @page {
      margin: 1cm;
      size: A4;
    }
  }
`;

// Payment methods: a branch transfer (shop pays later) vs a direct sale (same as walk-in,
// plus Credit for what stays on the customer's balance)
const TRANSFER_METHODS = ['Cash', 'Bank', 'Credit'];
const DIRECT_SALE_METHODS = ['Cash', 'Easypaisa Zohaib', 'Easypaisa Yasir', 'Faysal Bank', 'Credit'];

interface Customer {
  cus_id: string;
  cus_name: string;
  cus_phone: string;
  destination_branch?: string; // '' = direct customer (buys from the warehouse, no shop)
}

// One stock line: a product's stock outside batches, or one batch (own barcode / stock)
interface Product {
  id?: string;
  product_id?: string;
  product_batch_id?: string | null;
  batch_label?: string | null; // "Batch 001" / "Old Stock"; none for a product without batches
  product_name?: string;
  category?: string;
  price?: number; // shop cost in the customer's branch
  shop_price?: number; // shop selling price in the customer's branch
  stock?: number;
  barcode?: string;
}

interface CartItem {
  id: string;
  product_id?: string;
  product_batch_id?: string | null;
  batch_label?: string | null;
  product_name: string;
  category: string;
  unit_price: number;
  shop_price: number;
  quantity: number;
  price: number;
  discount: number;
  total: number;
  barcode: string;
}

// Helper function: Convert base64 to blob
const base64ToBlob = (base64: string, mimeType: string) => {
  const byteCharacters = atob(base64);
  const byteNumbers = new Array(byteCharacters.length);
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i);
  }
  const byteArray = new Uint8Array(byteNumbers);
  return new Blob([byteArray], { type: mimeType });
};

const WarehouseInvoicePage: React.FC = () => {
  const router = useRouter();
  const { showToast } = useToast();

  // User role state
  const [userRole, setUserRole] = useState<string | null>(null);
  const [roleLoading, setRoleLoading] = useState(true);

  // PDF viewing state
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string>('');
  const [billType, setBillType] = useState<string>('WAREHOUSE RECEIPT');

  // Customer state
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<string>('');

  // Search and selection state
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [defaultProducts, setDefaultProducts] = useState<Product[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const latestCustomerRef = useRef('');
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);

  // Item form state
  const [unitPrice, setUnitPrice] = useState<number | ''>('');
  const [shopPrice, setShopPrice] = useState<number | ''>('');
  // Direct customer: a sale - Rate is the price it is sold at, no shop price
  const isDirect = !!selectedCustomer && customers.find((c) => c.cus_id === selectedCustomer)?.destination_branch === '';
  const [quantity, setQuantity] = useState<number | ''>('');
  const [price, setPrice] = useState<number>(0);
  const [discount, setDiscount] = useState<number>(0);

  // Cart state
  const [selectedItems, setSelectedItems] = useState<CartItem[]>([]);
  
  // Payment state
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('Credit');
  const [paymentDate, setPaymentDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [amountPaid, setAmountPaid] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [manualDiscount, setManualDiscount] = useState<number>(0);

  // Calculate totals
  const totalAmount = selectedItems.reduce((sum, item) => sum + item.price, 0);
  const itemDiscount = selectedItems.reduce((sum, item) => sum + item.discount, 0);
  const totalDiscount = itemDiscount + manualDiscount;
  const finalAmount = totalAmount - totalDiscount;

  // Update amountPaid when finalAmount changes if modal is open
  useEffect(() => {
    // Credit (default): nothing paid now
    if (showPaymentModal && amountPaid === 0 && paymentMethod !== 'Credit') {
      setAmountPaid(finalAmount);
    }
  }, [finalAmount, showPaymentModal]);

  // Fetch products (only warehouse products with stock > 0) with the selected
  // customer's branch shop prices
  const fetchProducts = async (clearFirst = false) => {
    if (!selectedCustomer) return;
    const customerId = selectedCustomer;
    latestCustomerRef.current = customerId;
    // New customer: hide the previous branch's prices until this branch's arrive
    if (clearFirst) {
      setDefaultProducts([]);
      setSelectedProduct(null);
      setSelectedRowId(null);
      setUnitPrice('');
      setShopPrice('');
    }
    setProductsLoading(true);
    try {
      const response = await fetch(`/api/warehouse-invoice?customer_id=${encodeURIComponent(customerId)}`, {
        method: 'GET',
        credentials: 'include',
      });

      // Ignore a late reply for a customer that is no longer selected
      if (response.ok && latestCustomerRef.current === customerId) {
        const data = await response.json();
        setDefaultProducts(data);
      }
    } catch (error) {
      console.error('Error fetching warehouse products:', error);
    } finally {
      if (latestCustomerRef.current === customerId) setProductsLoading(false);
    }
  };

  // Fetch user role
  useEffect(() => {
    const fetchUserRole = async () => {
      try {
        const response = await fetch('/api/auth/session', {
          credentials: 'include',
        });
        if (response.ok) {
          const data = await response.json();
          if (data.user?.role) {
            setUserRole(data.user.role);
          }
        }
      } catch (error) {
        console.error('Error fetching user role:', error);
      } finally {
        setRoleLoading(false);
      }
    };

    fetchUserRole();
  }, []);

  // Filtering products for search
  useEffect(() => {
    if (!searchTerm.trim()) {
      setSearchResults([]);
      return;
    }
    // Any word order; spelling fallback (same rules as the backend product search)
    const filtered = searchProducts(defaultProducts, searchTerm, (p) => p.product_name, (p) => [p.barcode]);
    setSearchResults(filtered);
  }, [searchTerm, defaultProducts]);

  // Fetch data on mount
  useEffect(() => {
    fetchCustomers();
  }, []);

  useEffect(() => {
    fetchProducts(true);
  }, [selectedCustomer]);

  // Fetch customers
  const fetchCustomers = async () => {
    try {
      const response = await fetch('/api/warehouse-customers/viewcustomer?page=1&limit=1000', {
        method: 'GET',
        credentials: 'include',
      });

      if (response.ok) {
        const data = await response.json();
        const customersList = Array.isArray(data.data) ? data.data : [];
        setCustomers(customersList);
        
        // Auto-select European Sports from warehouse customers
        const euroSports = customersList.find((c: Customer) => 
          c.cus_name.toLowerCase().includes('european sports')
        );
        if (euroSports) {
          setSelectedCustomer(euroSports.cus_id);
        }
      }
    } catch (error) {
      console.error('Error fetching warehouse customers:', error);
    }
  };

  // Handle product selection
  const handleProductSelect = (product: Product) => {
    const stockQty = product.stock || 0;
    if (stockQty <= 0) {
      showToast('This product is out of stock in warehouse', 'error');
      return;
    }

    setSelectedProduct(product);
    setSelectedRowId(product.id || null);
    setUnitPrice(product.price || '');
    setShopPrice(product.shop_price || '');
    setQuantity('');
    setPrice(0);
    setSearchTerm(product.product_name || '');
    setSearchResults([]);
  };

  // Calculate price
  useEffect(() => {
    if (unitPrice && quantity) {
      setPrice(Number(unitPrice) * Number(quantity));
    } else {
      setPrice(0);
    }
  }, [unitPrice, quantity]);

  // Add item to cart
  const addToCart = () => {
    if (!selectedProduct && !searchTerm.trim()) {
      showToast('Please select a product', 'error');
      return;
    }
    if (!selectedProduct) {
      showToast('Product not found. Please select from the list.', 'error');
      return;
    }
    if (unitPrice === '' || Number(unitPrice) <= 0) {
      showToast(isDirect ? 'Please enter the Sale Price' : 'Please enter Rate (shop cost)', 'error');
      return;
    }
    if (!isDirect && (shopPrice === '' || Number(shopPrice) <= 0)) {
      showToast('Please enter Shop Selling Price', 'error');
      return;
    }
    if (!quantity || Number(quantity) < 1) {
      showToast('Quantity must be at least 1', 'error');
      return;
    }
    // The same line may already be in the list
    const inList = selectedItems.filter(i => i.id === selectedProduct.id).reduce((sum, i) => sum + i.quantity, 0);
    if (Number(quantity) + inList > (selectedProduct.stock || 0)) {
      showToast(`Only ${(selectedProduct.stock || 0) - inList} more available in warehouse for this barcode`, 'error');
      return;
    }

    const newItem: CartItem = {
      id: selectedProduct.id || '',
      product_id: selectedProduct.product_id,
      product_batch_id: selectedProduct.product_batch_id,
      batch_label: selectedProduct.batch_label,
      product_name: selectedProduct.product_name || '',
      category: selectedProduct.category || '',
      unit_price: Number(unitPrice),
      shop_price: isDirect ? 0 : Number(shopPrice),
      quantity: Number(quantity),
      price: price,
      discount: discount * Number(quantity),
      total: price,
      barcode: selectedProduct.barcode || ''
    };

    setSelectedItems([...selectedItems, newItem]);

    // Reset
    setSelectedProduct(null);
    setSelectedRowId(null);
    setUnitPrice('');
    setShopPrice('');
    setQuantity('');
    setPrice(0);
    setDiscount(0);
    setSearchTerm('');
  };

  const removeFromSelected = (index: number) => {
    const updated = [...selectedItems];
    updated.splice(index, 1);
    setSelectedItems(updated);
  };

  const clearAll = () => {
    setSelectedItems([]);
  };

  const handlePayment = () => {
    if (selectedItems.length === 0) {
      showToast('Please add items to the invoice', 'error');
      return;
    }
    // Direct sale: walk-in payment methods, paid in full by default; transfer: Credit
    if (isDirect) {
      setPaymentMethod('Cash');
      setAmountPaid(finalAmount);
    } else if (!TRANSFER_METHODS.includes(paymentMethod)) {
      setPaymentMethod('Credit');
      setAmountPaid(0);
    }
    setShowPaymentModal(true);
  };

  const submitPayment = async () => {
    if (!selectedCustomer) {
      showToast('Please select a customer', 'error');
      return;
    }

    if (submitting) return;
    setSubmitting(true);

    try {
      const response = await fetch('/api/warehouse-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          items: selectedItems.map(item => ({
            pro_name: item.product_name,
            product_id: item.product_id,
            product_batch_id: item.product_batch_id || null,
            pro_quantity: item.quantity,
            unit_price: item.unit_price,
            shop_price: item.shop_price,
            discount: item.discount / item.quantity,
            cat_name: item.category
          })),
          customer_id: selectedCustomer,
          payment_method: paymentMethod.toLowerCase(),
          payment_date: paymentDate,
          manual_discount: manualDiscount,
          amount_paid: amountPaid,
          notes: ''
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const pdfBlob = base64ToBlob(data.pdf, 'application/pdf');
        const pdfObjectUrl = URL.createObjectURL(pdfBlob);

        setPdfUrl(pdfObjectUrl);
        setBillType('WAREHOUSE RECEIPT');
        setShowPdfModal(true);

        // Branch customer (e.g. Karim Abad): invoice saved, but stock could not be added there yet
        if (data.transfer_status === 'pending') {
          Swal.fire(
            'Transfer Pending',
            `${data.invoice_no} saved, but stock was not added to the branch: ${data.transfer_error || 'unknown error'}. Use "Retry Transfer" on the Customer Payment page.`,
            'warning'
          );
        }

        clearAll();
        setShowPaymentModal(false);
        setManualDiscount(0);
        setAmountPaid(0);
        setPaymentMethod('Credit');
        fetchProducts(); // Refresh stock
      } else {
        const errorData = await response.json();
        const errorMessage = errorData.error || errorData.detail || 'Failed to create invoice';
        Swal.fire('Error', errorMessage, 'error');
      }
    } catch (error: any) {
      console.error('Submit Payment Error:', error);
      Swal.fire('Error', 'Server connection failed. Please check if the backend is running.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: printStyles }} />
      <div className="bg-white min-h-screen">
      {/* Navbar Header */}
      <nav className="flex items-center mb-4 md:mb-6 px-4 md:px-6 py-8 md:py-8 bg-regal-yellow shadow-lg relative">
  
        <div className="absolute left-1/2 transform -translate-x-1/2 text-center">
          <div className="text-lg md:text-2xl font-bold text-regal-black uppercase whitespace-nowrap">Warehouse Invoice</div>
          <div className="text-[10px] md:text-xs font-medium text-regal-black opacity-70">{isDirect ? '(Direct Sale)' : '(Stock Transfer)'}</div>
        </div>
      </nav>

      <div className="max-w-[98%] md:max-w-[95%] mx-auto px-2 md:px-4">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6">
          {/* Left Side - Form */}
          <div className="lg:col-span-1 space-y-3 md:space-y-4">
            <div className="regal-card p-3 md:p-6">
              <h2 className="text-lg md:text-xl font-semibold mb-3 md:mb-4">Add Product</h2>

              {/* Customer first: the prices shown are that customer's branch prices */}
              <div className="mb-3 md:mb-4">
                <label className="block text-sm font-medium mb-1">Target Customer</label>
                <select
                  value={selectedCustomer}
                  onChange={(e) => setSelectedCustomer(e.target.value)}
                  className="regal-input w-full h-9 py-1 disabled:bg-gray-100"
                  disabled={selectedItems.length > 0}
                >
                  <option value="">Select Customer</option>
                  {customers.map((customer) => (
                    <option key={customer.cus_id} value={customer.cus_id}>
                      {customer.cus_name}{customer.destination_branch === '' ? '  (Direct customer)' : '  (Branch)'}
                    </option>
                  ))}
                </select>
                {isDirect && (
                  <p className="text-xs text-blue-700 mt-1">Direct sale - stock leaves the warehouse, goes to no shop.</p>
                )}
                {selectedItems.length > 0 && (
                  <p className="text-xs text-gray-500 mt-1">Clear the items to change customer</p>
                )}
              </div>

              <div className="mb-3 md:mb-4">
                <label className="block text-sm font-medium mb-1">Product Name</label>
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search product..."
                  className="regal-input w-full h-9"
                />
              </div>

              {/* Which barcode (batch) is being sent - several lines can share a name */}
              <div className="mb-3 md:mb-4">
                <label className="block text-sm font-medium mb-1">Barcode</label>
                <input
                  type="text"
                  value={selectedProduct ? `${selectedProduct.barcode || '-'}${selectedProduct.batch_label ? `  (${selectedProduct.batch_label})` : ''}` : ''}
                  readOnly
                  placeholder="Select or scan a product"
                  className="regal-input w-full h-9 font-mono bg-gray-50 cursor-not-allowed"
                />
              </div>

              <div className="mb-3 md:mb-4">
                <label className="block text-sm font-medium mb-1">{isDirect ? 'Sale Price' : 'Rate (Shop Cost)'}</label>
                <input
                  type="number"
                  min="0"
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value === '' ? '' : Number(e.target.value))}
                  className="regal-input w-full h-9"
                  placeholder="Rate"
                />
              </div>

              {/* A direct sale goes to no shop: no shop price */}
              {!isDirect && (
                <div className="mb-3 md:mb-4">
                  <label className="block text-sm font-medium mb-1">Shop Selling Price</label>
                  <input
                    type="number"
                    min="0"
                    value={shopPrice}
                    onChange={(e) => setShopPrice(e.target.value === '' ? '' : Number(e.target.value))}
                    className="regal-input w-full h-9"
                    placeholder="Shop Selling Price"
                  />
                </div>
              )}

              <div className="mb-3 md:mb-4">
                <label className="block text-sm font-medium mb-1">Quantity</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value === '' ? '' : Number(e.target.value))}
                  className="regal-input w-full h-9"
                  placeholder="Quantity"
                />
              </div>

              <div className="mb-3 md:mb-4">
                <label className="block text-sm font-medium mb-1">Total Price</label>
                <input
                  type="number"
                  value={price}
                  className="regal-input w-full h-9 bg-gray-50"
                  readOnly
                />
              </div>

              <div className="mb-3 md:mb-4">
                <label className="block text-sm font-medium mb-1">Discount (per qty)</label>
                <input
                  type="number"
                  value={discount}
                  onChange={(e) => setDiscount(Number(e.target.value))}
                  className="regal-input w-full h-9"
                  placeholder="Discount"
                />
              </div>

              <button
                onClick={addToCart}
                className="regal-btn bg-regal-yellow text-regal-black w-1/2 mx-auto block py-2 mb-2"
              >
                Add
              </button>

              <button
                onClick={handlePayment}
                disabled={selectedItems.length === 0}
                className="regal-btn bg-regal-yellow text-regal-black w-1/2 mx-auto block py-2 mb-2 disabled:opacity-50"
              >
                Payment
              </button>

              <button
                onClick={clearAll}
                className="regal-btn bg-gray-300 text-black w-1/2 mx-auto block py-2 mb-3"
              >
                Clear
              </button>

              <div className="border-t pt-3 space-y-1">
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Subtotal:</span>
                  <span className="font-semibold">Rs. {totalAmount.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Total Items:</span>
                  <span className="font-semibold">{selectedItems.length}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Side - Lists */}
          <div className="lg:col-span-2 space-y-4 md:space-y-6">
            {/* Products Search/List */}
            <div className="regal-card p-3 md:p-6" style={{ minHeight: '350px' }}>
              <h2 className="text-lg md:text-xl font-semibold mb-3 md:mb-4">Warehouse Inventory</h2>

              <div className="mb-3 md:mb-4">
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search products by name or barcode..."
                  className="regal-input w-full h-10"
                />
              </div>

              {/* Fixed height: the side scroll bar stays at the card's bottom, not under a short list */}
              <div className="overflow-x-auto overflow-y-auto" style={{ height: '280px' }}>
                <table className="w-full min-w-[600px]">
                  <thead className="bg-gray-100 sticky top-0 z-10">
                    <tr>
                      <th className="px-4 py-4 text-left text-xs font-medium text-gray-500 uppercase">#</th>
                      <th className="px-4 py-4 text-left text-xs font-medium text-gray-500 uppercase">Product Name</th>
                      <th className="px-4 py-4 text-left text-xs font-medium text-gray-500 uppercase">Category</th>
                      <th className="px-4 py-4 text-left text-xs font-medium text-gray-500 uppercase">{isDirect ? 'Price' : 'Shop Cost'}</th>
                      {!isDirect && <th className="px-4 py-4 text-left text-xs font-medium text-gray-500 uppercase">Shop Price</th>}
                      <th className="px-4 py-4 text-left text-xs font-medium text-gray-500 uppercase">W-Stock</th>
                      <th className="px-4 py-4 text-left text-xs font-medium text-gray-500 uppercase">Barcode</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-200">
                    {productsLoading && defaultProducts.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-gray-500 italic">Loading prices...</td>
                      </tr>
                    )}
                    {(searchResults.length > 0 ? searchResults : defaultProducts).map((product, index) => (
                      <tr
                        key={product.id || index}
                        onClick={() => handleProductSelect(product)}
                        className={`${
                          selectedRowId === product.id ? 'bg-yellow-100 ring-2 ring-blue-500' : ''
                        } cursor-pointer hover:bg-yellow-50`}
                      >
                        <td className="px-4 py-4 text-sm text-gray-900">{index + 1}</td>
                        <td className="px-4 py-4 text-sm font-medium text-gray-900">
                          {product.product_name}
                          {product.batch_label && (
                            <div className="text-xs font-semibold text-regal-black">{product.batch_label}</div>
                          )}
                        </td>
                        <td className="px-4 py-4 text-sm text-gray-900">{product.category || '-'}</td>
                        <td className="px-4 py-4 text-sm font-semibold text-gray-900">
                          {product.price ? product.price : <span className="text-red-600">Not set yet</span>}
                        </td>
                        {!isDirect && (
                          <td className="px-4 py-4 text-sm font-semibold text-gray-900">
                            {product.shop_price ? product.shop_price : <span className="text-red-600">Not set yet</span>}
                          </td>
                        )}
                        <td className="px-4 py-4 text-sm text-gray-900 font-bold">{product.stock || 0}</td>
                        <td className="px-4 py-4 text-xs font-mono text-gray-700 whitespace-nowrap">{product.barcode || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Selected Items Table */}
            <div className="regal-card p-3 md:p-6" style={{ minHeight: '330px' }}>
              <h2 className="text-lg md:text-xl font-semibold mb-3 md:mb-4">{isDirect ? 'Selected Sale Items' : 'Selected Transfer Items'} ({selectedItems.length})</h2>
              {/* Fixed height: the side scroll bar stays at the card's bottom, not under a short table */}
              <div className="overflow-x-auto overflow-y-auto" style={{ height: '230px' }}>
                <table className="w-full min-w-[600px]">
                  <thead className="bg-gray-100 sticky top-0">
                    <tr>
                      <th className="px-3 py-4 text-left text-xs font-medium text-gray-500 uppercase">Product</th>
                      <th className="px-3 py-4 text-left text-xs font-medium text-gray-500 uppercase">{isDirect ? 'Price' : 'Rate'}</th>
                      {!isDirect && <th className="px-3 py-4 text-left text-xs font-medium text-gray-500 uppercase">Shop Price</th>}
                      <th className="px-3 py-4 text-left text-xs font-medium text-gray-500 uppercase">Qty</th>
                      <th className="px-3 py-4 text-left text-xs font-medium text-gray-500 uppercase">Discount</th>
                      <th className="px-3 py-4 text-left text-xs font-medium text-gray-500 uppercase">Total</th>
                      <th className="px-3 py-4 text-left text-xs font-medium text-gray-500 uppercase">Barcode</th>
                      <th className="px-3 py-4 text-left text-xs font-medium text-gray-500 uppercase">Action</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-200">
                    {selectedItems.map((item, index) => (
                      <tr key={index} className="hover:bg-gray-50">
                        <td className="px-3 py-4 text-sm">
                          {item.product_name}
                          {item.batch_label && <div className="text-[11px] text-gray-400">{item.batch_label}</div>}
                        </td>
                        <td className="px-3 py-4 text-sm">{item.unit_price}</td>
                        {!isDirect && <td className="px-3 py-4 text-sm">{item.shop_price}</td>}
                        <td className="px-3 py-4 text-sm font-bold">{item.quantity}</td>
                        <td className="px-3 py-4 text-sm text-red-700">{item.discount}</td>
                        <td className="px-3 py-4 text-sm font-semibold">{item.price - item.discount}</td>
                        <td className="px-3 py-4 text-xs font-mono text-gray-600 whitespace-nowrap">{item.barcode || '-'}</td>
                        <td className="px-3 py-4 text-sm">
                          <button
                            onClick={() => removeFromSelected(index)}
                            className="text-red-600 hover:text-red-900"
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                    {selectedItems.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-3 py-8 text-center text-gray-500 italic">
                          {isDirect ? 'No items added for sale' : 'No items added for transfer'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-3 md:p-4">
          <div className="bg-white rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto p-3 md:p-6">
            <div className="flex justify-between items-center mb-3 md:mb-4">
              <h2 className="text-lg md:text-xl font-bold uppercase">Complete Warehouse Invoice</h2>
              <button onClick={() => setShowPaymentModal(false)} disabled={submitting} className="text-gray-500 hover:text-gray-700 text-2xl disabled:opacity-50 disabled:cursor-not-allowed">×</button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:gap-4 mb-3 md:mb-4">
              <div>
                <label className="block text-sm font-medium mb-1">Target Customer</label>
                <input
                  type="text"
                  value={customers.find(c => c.cus_id === selectedCustomer)?.cus_name || ''}
                  className="regal-input w-full bg-gray-100"
                  readOnly
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 mb-3 md:mb-4">
              <div>
                <label className="block text-sm font-medium mb-1">{isDirect ? 'Sale' : 'Transfer Logic'}</label>
                <div className="p-2 bg-blue-50 text-blue-800 rounded text-xs font-semibold">
                  {isDirect ? 'Decrease Warehouse Stock (sold - no shop)' : 'Decrease Warehouse Stock → Increase Shop Stock'}
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Total Amount</label>
                <input type="number" value={totalAmount} className="regal-input w-full bg-gray-100" readOnly />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 mb-3 md:mb-4">
              <div>
                <label className="block text-sm font-medium mb-1">Additional Discount</label>
                <input
                  type="number"
                  value={manualDiscount}
                  onChange={(e) => setManualDiscount(Number(e.target.value))}
                  className="regal-input w-full"
                  placeholder="Enter discount"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Net Total</label>
                <input type="number" value={finalAmount} className="regal-input w-full bg-gray-100 font-bold" readOnly />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 mb-3 md:mb-4">
              <div>
                <label className="block text-sm font-medium mb-1">Amount Paid*</label>
                <input
                  type="number"
                  value={amountPaid}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (val > finalAmount) {
                      showToast('Paid amount cannot exceed total amount', 'error');
                      setAmountPaid(finalAmount);
                    } else {
                      setAmountPaid(val);
                    }
                  }}
                  className="regal-input w-full border-blue-500 font-bold"
                  placeholder="Enter paid amount"
                />
              </div>
              <div className="flex flex-col justify-end">
                 <div className="p-3 bg-yellow-50 text-yellow-800 rounded text-xs font-semibold border border-yellow-200">
                    Remaining: Rs. {(finalAmount - amountPaid).toFixed(2)}
                 </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 mb-3 md:mb-6">
              <div>
                <label className="block text-sm font-medium mb-1">Payment Method</label>
                <select 
                  value={paymentMethod} 
                  onChange={(e) => {
                    setPaymentMethod(e.target.value);
                    if (e.target.value === 'Credit') {
                      setAmountPaid(0);
                    } else {
                      setAmountPaid(finalAmount);
                    }
                  }} 
                  className="regal-input w-full"
                >
                  {isDirect
                    ? DIRECT_SALE_METHODS.map((m) => <option key={m} value={m}>{m}</option>)
                    : (
                      <>
                        <option value="Cash">Cash</option>
                        <option value="Bank">Bank Transfer</option>
                        <option value="Credit">Credit</option>
                      </>
                    )}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">{isDirect ? 'Sale Date' : 'Transfer Date'}</label>
                <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="regal-input w-full" />
              </div>
            </div>

            <div className="flex gap-2">
              <button
                onClick={submitPayment}
                disabled={submitting}
                className="regal-btn bg-regal-yellow text-regal-black flex-1 hover:bg-yellow-600 shadow-md font-bold uppercase tracking-wider disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-regal-yellow"
              >
                {submitting ? (isDirect ? 'Saving Sale...' : 'Transferring Stock...') : (isDirect ? 'Confirm Sale & Print' : 'Confirm Transfer & Print')}
              </button>
              <button
                onClick={() => setShowPaymentModal(false)}
                disabled={submitting}
                className="regal-btn bg-gray-300 text-black flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PDF Modal */}
      {showPdfModal && pdfUrl && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 backdrop-blur-sm" onClick={() => setShowPdfModal(false)}>
          <div className="bg-white rounded-lg p-6 max-w-4xl w-full max-h-[95vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-semibold">{billType}</h2>
              <button onClick={() => setShowPdfModal(false)} className="text-gray-500 hover:text-gray-700 p-2">×</button>
            </div>
            <iframe src={pdfUrl} className="w-full h-[80vh] border-2 border-gray-300 rounded-lg" title={billType} />
          </div>
        </div>
      )}
    </div>
    </>
  );
};

export default WarehouseInvoicePage;
