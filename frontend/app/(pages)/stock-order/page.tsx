'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useToast } from '@/components/ui/Toast';
import Swal from 'sweetalert2';
import { useSearchParams, useRouter } from 'next/navigation';
import PageHeader from '@/components/ui/PageHeader';
import Pagination from '@/components/ui/Pagination';
import SearchBox from '@/components/ui/SearchBox';
import { useLatestRequest } from '@/lib/useLatestRequest';

interface StockOrderProduct {
  id: string;
  name: string;
  barcode: string;
  category: string;
  stock: number;
  pending_qty?: number;
}

// One product in the Order List (nothing is sent until "Confirm & Send")
interface OrderItem {
  id: string;
  name: string;
  barcode: string;
  category: string;
  stock: number;
  pending: number; // units already ordered and still open
  qty: string;
  note: string;
}

type StockFilter = 'zero' | 'short' | 'all';

// The list is kept in the browser so a refresh or accidental close does not lose it
const LIST_KEY = 'stockOrderList:v1';

const validQty = (raw: string) => {
  const n = parseInt(raw, 10);
  return !isNaN(n) && n > 0 && String(n) === raw.trim() ? n : 0;
};

const StockOrderPage: React.FC = () => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useToast();

  const [filter, setFilter] = useState<StockFilter>(
    (searchParams.get('filter') as StockFilter) || 'all'
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [products, setProducts] = useState<StockOrderProduct[]>([]);
  const [loading, setLoading] = useState(false);
  // Tab or page switch: show the grey loading block (typing a search keeps the old rows)
  const [switching, setSwitching] = useState(false);
  const [orderQuantities, setOrderQuantities] = useState<Record<string, string>>({});
  const [orderNotes, setOrderNotes] = useState<Record<string, string>>({});

  const [orderList, setOrderList] = useState<OrderItem[]>([]);
  const [listReady, setListReady] = useState(false);
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize] = useState(8);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPagesFromApi, setTotalPagesFromApi] = useState(0);

  const filterLabels: Record<StockFilter, string> = {
    zero: 'Zero Stock',
    short: 'Short Stock',
    all: 'All Products',
  };

  // ---- Order List kept in the browser ----
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LIST_KEY) || '[]');
      if (Array.isArray(saved)) setOrderList(saved);
    } catch {
      /* broken saved list: start empty */
    }
    setListReady(true);
  }, []);

  useEffect(() => {
    if (!listReady) return;
    if (orderList.length) localStorage.setItem(LIST_KEY, JSON.stringify(orderList));
    else localStorage.removeItem(LIST_KEY);
  }, [orderList, listReady]);

  const { start, loadedOnce } = useLatestRequest();

  const fetchProducts = useCallback(async () => {
    const req = start();
    try {
      setLoading(true);
      const params = new URLSearchParams();
      params.append('filter', filter);
      params.append('page', currentPage.toString());
      params.append('limit', pageSize.toString());
      if (searchTerm) {
        params.append('search_string', searchTerm);
      }

      const response = await fetch(`/api/shoporder/stock-list?${params.toString()}`, {
        method: 'GET',
        credentials: 'include',
      });

      if (!req.isLatest()) return; // a newer search started: its answer wins
      if (response.ok) {
        const data = await response.json();
        if (!req.isLatest()) return;
        setProducts(data.data || []);
        setTotalItems(data.total || 0);
        setTotalPagesFromApi(data.total_pages || 0);
      } else {
        const errorData = await response.json();
        showToast(errorData.error || 'Failed to fetch products', 'error');
      }
    } catch (error) {
      if (!req.isLatest()) return;
      console.error('Error fetching stock order products:', error);
      showToast('Error fetching products', 'error');
    } finally {
      if (req.isLatest()) {
        setLoading(false);
        setSwitching(false);
      }
      req.finish();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, currentPage, pageSize, searchTerm]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const handleFilterChange = (newFilter: StockFilter) => {
    if (newFilter === filter) return;
    setSwitching(true);
    setFilter(newFilter);
    setCurrentPage(1);
    router.replace(`/stock-order?filter=${newFilter}`);
  };

  const inList = (productId: string) => orderList.find((i) => i.id === productId);

  const scrollToList = () => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // ---- Add to the Order List (nothing is sent yet) ----
  const handleAdd = (product: StockOrderProduct) => {
    const rawQty = (orderQuantities[product.id] || '').trim();
    if (!validQty(rawQty)) {
      showToast('Enter a valid order quantity', 'error');
      return;
    }
    if (inList(product.id)) {
      showToast(`${product.name} is already in the Order List`, 'error');
      return;
    }
    const pending = product.pending_qty || 0;
    setOrderList((prev) => [
      ...prev,
      {
        id: product.id,
        name: product.name,
        barcode: product.barcode,
        category: product.category,
        stock: product.stock,
        pending,
        qty: rawQty,
        note: (orderNotes[product.id] || '').trim(),
      },
    ]);
    setOrderQuantities((prev) => ({ ...prev, [product.id]: '' }));
    setOrderNotes((prev) => ({ ...prev, [product.id]: '' }));
    showToast(
      pending > 0
        ? `Added. Note: ${product.name} already has ${pending} unit(s) ordered and pending`
        : `${product.name} added to the Order List`,
      pending > 0 ? 'warning' : 'success'
    );
  };

  // "Edit" on a table row: jump to that product in the list
  const handleEditInList = (productId: string) => {
    const el = document.getElementById(`order-qty-${productId}`) as HTMLInputElement | null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.focus();
      el.select();
    } else {
      scrollToList();
    }
  };

  const updateItem = (productId: string, patch: Partial<OrderItem>) => {
    setOrderList((prev) => prev.map((i) => (i.id === productId ? { ...i, ...patch } : i)));
  };

  const removeItem = (productId: string) => {
    setOrderList((prev) => prev.filter((i) => i.id !== productId));
  };

  const handleClearAll = async () => {
    const result = await Swal.fire({
      title: 'Clear Order List?',
      text: `Remove all ${orderList.length} product(s) from the list? Nothing has been sent yet.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Yes, clear',
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#d33',
    });
    if (result.isConfirmed) setOrderList([]);
  };

  const invalidItems = orderList.filter((i) => !validQty(i.qty));
  const totalUnits = orderList.reduce((sum, i) => sum + validQty(i.qty), 0);

  // Send Order: the list on the page is the review, so it is sent straight away
  const handleSend = async () => {
    if (orderList.length === 0 || sending) return;
    if (invalidItems.length) {
      showToast(`Enter a valid quantity for ${invalidItems[0].name}`, 'error');
      document.getElementById(`order-qty-${invalidItems[0].id}`)?.focus();
      return;
    }
    setSending(true);
    try {
      const response = await fetch('/api/shoporder/create-bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          items: orderList.map((i) => ({
            product_id: i.id,
            quantity_ordered: validQty(i.qty),
            note: i.note.trim() || undefined,
          })),
        }),
      });

      if (response.ok) {
        const data = await response.json();
        setOrderList([]);
        Swal.fire({
          title: 'Order Sent!',
          text: `${data.count} product(s), ${data.units} unit(s) sent for approval.`,
          icon: 'success',
          timer: 2500,
          timerProgressBar: true,
          showConfirmButton: false,
        });
        fetchProducts(); // refresh the "already ordered" counts
      } else {
        const errorData = await response.json();
        showToast(errorData.error || 'Failed to send the order', 'error');
      }
    } catch (error) {
      console.error('Error sending shop order list:', error);
      showToast('Error sending the order', 'error');
    } finally {
      setSending(false);
    }
  };

  const handlePageChange = (page: number) => {
    if (page === currentPage) return;
    setSwitching(true);
    setCurrentPage(page);
  };

  const pendingNote = (pending: number) => (
    <div className="text-xs text-amber-700 mt-0.5 flex items-center gap-1">
      <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
      </svg>
      Already ordered: {pending} pending
    </div>
  );

  return (
    <div className="p-2 py-5 bg-white pt-14 md:pt-0">
      <PageHeader title="Stock Order" />

      <div className="flex flex-col sm:flex-row items-start justify-between gap-4 mb-4">
        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <button
              onClick={() => setShowSearch(!showSearch)}
              className="regal-btn bg-regal-yellow text-regal-black whitespace-nowrap px-4 py-2 flex items-center gap-2"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              Search
            </button>
            {orderList.length > 0 && (
              <button
                onClick={scrollToList}
                className="regal-btn bg-regal-black text-white whitespace-nowrap px-4 py-2 flex items-center gap-2"
              >
                Order List ({orderList.length})
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
                </svg>
              </button>
            )}
          </div>

          {showSearch && (
            <div className="flex gap-2 mt-2">
              <SearchBox
                value={searchTerm}
                onChange={setSearchTerm}
                resetPage={() => setCurrentPage(1)}
                placeholder="Search by name or barcode..."
                inputClassName="regal-input w-full pl-10 pr-4 py-4"
                autoFocus
              />
            </div>
          )}
        </div>

        {/* Stock filter - top right */}
        <div className="flex gap-2">
          {(['zero', 'short', 'all'] as StockFilter[]).map((f) => (
            <button
              key={f}
              onClick={() => handleFilterChange(f)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                filter === f
                  ? 'bg-regal-yellow text-regal-black'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {filterLabels[f]}
            </button>
          ))}
        </div>
      </div>

      {loading && (!loadedOnce || switching) ? (
        <div className="text-center py-4">
          <div className="animate-pulse">
            <div className="h-12 bg-gray-200 rounded mb-4"></div>
            <div className="h-64 bg-gray-200 rounded"></div>
          </div>
        </div>
      ) : (
        <div className="border-0 p-0">
          <div className="overflow-x-auto">
            <table className="w-full table-fixed">
              <thead className="bg-gray-100">
                <tr className="text-xs text-gray-900 uppercase tracking-wider font-semibold">
                  <th className="px-3 py-5 text-left w-16">S.No</th>
                  <th className="px-3 py-5 text-left w-48">Product Name</th>
                  <th className="px-3 py-5 text-left w-32">Barcode</th>
                  <th className="px-3 py-5 text-left w-28">Category</th>
                  <th className="px-3 py-5 text-center w-24">Current Stock</th>
                  <th className="px-3 py-5 text-left w-32">Order Quantity</th>
                  <th className="px-3 py-5 text-left w-36">Note (Optional)</th>
                  <th className="px-3 py-5 text-left w-32">Action</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {products.map((product, index) => {
                  const added = inList(product.id);
                  return (
                    <tr
                      key={product.id}
                      className={`text-sm text-gray-900 transition-colors ${added ? 'bg-green-50' : 'hover:bg-gray-50'}`}
                    >
                      <td className="px-3 py-4">{(currentPage - 1) * pageSize + index + 1}</td>
                      <td className="px-3 py-4 font-medium">
                        {product.name}
                        {(product.pending_qty || 0) > 0 && pendingNote(product.pending_qty || 0)}
                      </td>
                      <td className="px-3 py-4">{product.barcode || '-'}</td>
                      <td className="px-3 py-4">{product.category || 'N/A'}</td>
                      <td className="px-3 py-4 text-center">
                        <span className={product.stock <= 0 ? 'text-red-600 font-semibold' : 'text-yellow-700 font-semibold'}>
                          {product.stock}
                        </span>
                      </td>
                      {added ? (
                        <td className="px-3 py-4" colSpan={2}>
                          <span className="inline-flex items-center gap-1 text-green-700 font-medium">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                            </svg>
                            In list ({added.qty || 0})
                          </span>
                        </td>
                      ) : (
                        <>
                          <td className="px-3 py-4">
                            <input
                              type="number"
                              min={1}
                              value={orderQuantities[product.id] || ''}
                              onChange={(e) => setOrderQuantities((prev) => ({ ...prev, [product.id]: e.target.value }))}
                              onKeyDown={(e) => { if (e.key === 'Enter') handleAdd(product); }}
                              className="regal-input w-24 py-1"
                              placeholder="Qty"
                            />
                          </td>
                          <td className="px-3 py-4">
                            <input
                              type="text"
                              value={orderNotes[product.id] || ''}
                              onChange={(e) => setOrderNotes((prev) => ({ ...prev, [product.id]: e.target.value }))}
                              onKeyDown={(e) => { if (e.key === 'Enter') handleAdd(product); }}
                              className="regal-input w-32 py-1"
                              placeholder="Player name"
                              maxLength={255}
                            />
                          </td>
                        </>
                      )}
                      <td className="px-3 py-4">
                        {added ? (
                          <button
                            onClick={() => handleEditInList(product.id)}
                            className="regal-btn w-20 px-3 py-1.5 text-sm bg-gray-200 text-gray-800 hover:bg-gray-300"
                          >
                            Edit
                          </button>
                        ) : (
                          <button
                            onClick={() => handleAdd(product)}
                            className="regal-btn w-20 px-3 py-1.5 text-sm bg-regal-yellow text-regal-black"
                          >
                            + Add
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {products.length === 0 && (
              <p className="text-center py-12 text-gray-500">No products found</p>
            )}
          </div>

          {totalPagesFromApi > 1 && (
            <div className="mt-4">
              <Pagination
                currentPage={currentPage}
                totalPages={totalPagesFromApi}
                totalItems={totalItems}
                pageSize={pageSize}
                baseUrl="/stock-order"
                onPageChange={handlePageChange}
              />
            </div>
          )}
        </div>
      )}

      {/* ---- Order List: everything added from Zero / Short / All and search ---- */}
      <div ref={listRef} className="regal-card mt-6 mb-6 !p-2 md:!p-6 scroll-mt-4">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold">Order List</h3>
          {orderList.length > 0 && (
            <div className="text-sm text-gray-500">
              <span className="font-semibold text-regal-black">{orderList.length}</span> product{orderList.length !== 1 ? 's' : ''}
              <span className="mx-1.5 text-gray-300">|</span>
              <span className="font-semibold text-regal-black">{totalUnits}</span> units
            </div>
          )}
        </div>

        {orderList.length === 0 ? (
          <p className="text-center py-8 text-gray-500 text-sm">
            No products added yet. Enter a quantity in the table above and click + Add.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-xs text-gray-500 uppercase tracking-wider font-semibold">
                    <th className="px-4 py-3 text-left">#</th>
                    <th className="px-4 py-3 text-left">Product</th>
                    <th className="px-4 py-3 text-left">Category</th>
                    <th className="px-4 py-3 text-center">Current Stock</th>
                    <th className="px-4 py-3 text-left">Order Quantity</th>
                    <th className="px-4 py-3 text-left">Note (Optional)</th>
                    <th className="px-4 py-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {orderList.map((item, index) => (
                    <tr key={item.id} className="hover:bg-gray-50 text-sm transition-colors">
                      <td className="px-4 py-3 text-gray-400 text-xs">{index + 1}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-gray-900">{item.name}</div>
                        <div className="text-xs text-gray-400 mt-0.5">{item.barcode || '-'}</div>
                        {item.pending > 0 && pendingNote(item.pending)}
                      </td>
                      <td className="px-4 py-3 text-gray-700">{item.category || 'N/A'}</td>
                      <td className="px-4 py-3 text-center">
                        <span className={item.stock <= 0 ? 'text-red-600 font-semibold' : 'text-yellow-700 font-semibold'}>
                          {item.stock}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <input
                          id={`order-qty-${item.id}`}
                          type="number"
                          min={1}
                          value={item.qty}
                          onChange={(e) => updateItem(item.id, { qty: e.target.value })}
                          className={`regal-input w-24 py-1 ${validQty(item.qty) ? '' : '!border-red-500'}`}
                          placeholder="Qty"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="text"
                          value={item.note}
                          onChange={(e) => updateItem(item.id, { note: e.target.value })}
                          className="regal-input w-40 py-1"
                          placeholder="Player name"
                          maxLength={255}
                        />
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          onClick={() => removeItem(item.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium text-red-600 hover:bg-red-50 hover:text-red-700 transition-colors"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                onClick={handleClearAll}
                disabled={sending}
                className="regal-btn bg-gray-200 text-gray-700 hover:bg-gray-300 disabled:opacity-50 w-full sm:w-auto"
              >
                Clear All
              </button>
              <button
                onClick={handleSend}
                disabled={sending}
                className="regal-btn bg-green-600 text-white disabled:opacity-50 disabled:cursor-not-allowed w-full sm:w-auto"
              >
                {sending ? 'Sending...' : `Send Order (${orderList.length})`}
              </button>
            </div>
          </>
        )}
      </div>

    </div>
  );
};

export default StockOrderPage;
