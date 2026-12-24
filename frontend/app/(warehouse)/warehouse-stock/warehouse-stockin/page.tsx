'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useToast } from '@/components/ui/Toast';
import Swal from 'sweetalert2';
import { useRouter } from 'next/navigation';
import PageHeader from '@/components/ui/PageHeader';
import { printZplLabels } from '@/lib/qzPrint';
import { OpenBatch, batchNo, batchOption, batchPrices, batchPriceBreakdown, billOf, fetchOpenBatches } from '@/lib/batchLines';
import VendorBillModal from '@/components/VendorBillModal';

interface WarehouseStockInItem {
  product_id: string;
  product_name: string;
  barcode: string;
  quantity: number;
  cost_price: number;
  selling_price: number;
  total_cost: number;
  date: string;
  vendor_id?: string;
  vendor_name?: string;
  batch_id?: string;
  batch_no?: number;
  batch_barcode?: string; // known after the Stock In is saved
}

interface Product {
  pro_id: string;
  pro_name: string;
  pro_barcode: string;
  pro_price: number;
  pro_cost: number;
  stock: number;
  warehouse_stock: number;
  warehouse_cost?: number;
  is_warehouse_product: boolean;
}

interface WarehouseVendor {
  id: string;
  name: string;
  vendor_code?: string | null;
  balance: number;
}


type SearchMode = 'barcode' | 'name';

// Name search: products per load; scrolling the dropdown to its end loads the next ones
const SEARCH_PAGE_SIZE = 50;

const vendorLabel = (v: WarehouseVendor) => `${v.name.trim()}${v.vendor_code ? ` (${v.vendor_code})` : ''}`;

const WarehouseStockInPage: React.FC = () => {
  const router = useRouter();
  const { showToast } = useToast();
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const nameSearchRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const [searchMode, setSearchMode] = useState<SearchMode>('barcode');
  const [barcode, setBarcode] = useState('');
  const [nameSearch, setNameSearch] = useState('');
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [nameSearching, setNameSearching] = useState(false);
  const [searchTotal, setSearchTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  // The search the dropdown belongs to; answers of an older search are ignored
  const searchListRef = useRef<{ query: string; page: number; hasMore: boolean; loading: boolean } | null>(null);

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState('');
  const [costPrice, setCostPrice] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [vendors, setVendors] = useState<WarehouseVendor[]>([]);
  const [selectedVendorId, setSelectedVendorId] = useState('');
  const [allOpenBatches, setAllOpenBatches] = useState<OpenBatch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState(''); // '' = no batch (old way)
  const [sellingEdited, setSellingEdited] = useState(false); // typed by hand: stop auto-filling
  const [billModalOpen, setBillModalOpen] = useState(false); // add / edit the vendor's bill in the batch
  // Where the chosen product came from last time (shown under Batch; picked as the default)
  const [lastSource, setLastSource] = useState<{ batch_no: number | null; warehouse_vendor_id: string | null } | null>(null);

  const [stockInItems, setStockInItems] = useState<WarehouseStockInItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    fetchVendors();
  }, []);

  // All open batches (lots) with their vendors' bills, loaded once; the newest is picked
  useEffect(() => {
    fetchOpenBatches().then(setAllOpenBatches).catch((error) => showToast(error.message, 'error'));
  }, []);

  useEffect(() => {
    setSelectedBatchId((current) => (allOpenBatches.some((b) => b.id === current) ? current : allOpenBatches[0]?.id || ''));
  }, [allOpenBatches]);

  const selectedBatch = allOpenBatches.find((b) => b.id === selectedBatchId) || null;
  // The vendor's bill in this batch; none until the vendor is added to the batch
  const selectedBill = billOf(selectedBatch, selectedVendorId);
  const prices = selectedBill && parseFloat(costPrice) > 0 ? batchPrices(parseFloat(costPrice), selectedBill) : null;
  const replaceBatch = (updated: OpenBatch) =>
    setAllOpenBatches((list) => list.map((b) => (b.id === updated.id ? updated : b)));

  // The product already stocked in this batch from this vendor: its saved cost / price, locked
  // (null = first time here - cost typed, price from the bill's formula, both editable)
  const [savedLine, setSavedLine] = useState<{ cost: number; selling_price: number; barcode: string } | null>(null);
  const [savedLoading, setSavedLoading] = useState(false);
  const billId = selectedBill?.id;
  useEffect(() => {
    setSavedLine(null);
    if (!selectedProduct || !selectedBatchId || !selectedVendorId || !billId) return;
    let cancelled = false;
    setSavedLoading(true);
    const params = new URLSearchParams({ batch_id: selectedBatchId, vendor_id: selectedVendorId });
    fetch(`/api/warehouse-batches/product/${selectedProduct.pro_id}/saved?${params.toString()}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((data) => {
        if (cancelled || !data.saved) return;
        setSavedLine({ cost: data.cost, selling_price: data.selling_price, barcode: data.barcode });
        setCostPrice(String(data.cost));
        setSellingPrice(String(data.selling_price));
      })
      .catch(() => { if (!cancelled) showToast('Could not load the saved batch price', 'error'); })
      .finally(() => { if (!cancelled) setSavedLoading(false); });
    return () => { cancelled = true; };
  }, [selectedProduct?.pro_id, selectedBatchId, selectedVendorId, billId]);

  // Batch price follows the cost until typed by hand (not for a saved line: its price stays)
  useEffect(() => {
    if (prices && !sellingEdited && !savedLine) setSellingPrice(String(prices.selling));
  }, [prices?.selling, sellingEdited, selectedProduct?.pro_id, savedLine]);

  // A new product / batch / vendor starts with the worked-out price again
  useEffect(() => {
    setSellingEdited(false);
  }, [selectedProduct?.pro_id, selectedBatchId, selectedVendorId]);


  useEffect(() => {
    if (searchMode === 'barcode') barcodeInputRef.current?.focus();
    else nameSearchRef.current?.focus();
    setSelectedProduct(null);
    setBarcode('');
    setNameSearch('');
    setSearchResults([]);
    setShowDropdown(false);
  }, [searchMode]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current && !dropdownRef.current.contains(e.target as Node) &&
        nameSearchRef.current && !nameSearchRef.current.contains(e.target as Node)
      ) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Debounced name search — only warehouse products
  useEffect(() => {
    if (!nameSearch.trim() || nameSearch.length < 2) {
      searchListRef.current = null;
      setNameSearching(false);
      setLoadingMore(false);
      setSearchResults([]);
      setShowDropdown(false);
      return;
    }
    const timer = setTimeout(() => performNameSearch(nameSearch), 300);
    return () => clearTimeout(timer);
  }, [nameSearch]);

  const fetchVendors = async () => {
    try {
      const response = await fetch('/api/warehouse-vendors/', { method: 'GET', credentials: 'include' });
      if (response.ok) {
        const data = await response.json();
        setVendors(Array.isArray(data) ? data : []);
      }
    } catch {
      showToast('Failed to fetch warehouse vendors', 'error');
    }
  };

  // warehouse=true: the server sends (and counts) warehouse products only
  const fetchSearchPage = (query: string, page: number) => fetch(
    `/api/products/viewproduct?warehouse=true&search_string=${encodeURIComponent(query)}&page=${page}&limit=${SEARCH_PAGE_SIZE}`,
    { method: 'GET', credentials: 'include' }
  );

  const performNameSearch = async (query: string) => {
    const list = { query, page: 0, hasMore: false, loading: true };
    searchListRef.current = list;
    setNameSearching(true);
    setLoadingMore(false);
    try {
      const response = await fetchSearchPage(query, 1);
      if (response.ok) {
        const data = await response.json();
        if (searchListRef.current !== list) return;
        const products: Product[] = (data.data || []);
        list.page = 1;
        list.hasMore = Boolean(data.has_more);
        setSearchResults(products);
        setSearchTotal(data.total ?? products.length);
        setShowDropdown(products.length > 0);
        if (dropdownRef.current) dropdownRef.current.scrollTop = 0;
      }
    } catch {
      if (searchListRef.current === list) setSearchResults([]);
    } finally {
      list.loading = false;
      if (searchListRef.current === list) setNameSearching(false);
    }
  };

  const loadMoreResults = async () => {
    const list = searchListRef.current;
    if (!list || list.loading || !list.hasMore) return;
    list.loading = true;
    setLoadingMore(true);
    try {
      const response = await fetchSearchPage(list.query, list.page + 1);
      if (response.ok) {
        const data = await response.json();
        if (searchListRef.current !== list) return;
        const products: Product[] = (data.data || []);
        list.page += 1;
        list.hasMore = Boolean(data.has_more);
        setSearchResults((prev) => {
          const shown = new Set(prev.map((p) => p.pro_id));
          return [...prev, ...products.filter((p) => !shown.has(p.pro_id))];
        });
      }
    } catch {
      // Scrolling again retries
    } finally {
      list.loading = false;
      if (searchListRef.current === list) setLoadingMore(false);
    }
  };

  const handleDropdownScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 200) loadMoreResults();
  };

  // The product's last batch + vendor become the defaults - only while no vendor is chosen:
  // a vendor picked by hand is never changed (its goods must go to its own line / barcode)
  const applyLastSource = async (productId: string) => {
    setLastSource(null);
    try {
      const response = await fetch(`/api/warehouse-batches/product/${productId}/last`, { credentials: 'include' });
      if (!response.ok) return;
      const last = await response.json();
      if (!selectedVendorId) {
        if (last.warehouse_vendor_id && vendors.some((v) => v.id === last.warehouse_vendor_id)) {
          setSelectedVendorId(last.warehouse_vendor_id);
        }
        if (last.batch_id && last.batch_status === 'OPEN' && allOpenBatches.some((b) => b.id === last.batch_id)) {
          setSelectedBatchId(last.batch_id);
        }
      }
      if (last.warehouse_vendor_id) setLastSource({ batch_no: last.batch_no, warehouse_vendor_id: last.warehouse_vendor_id });
    } catch {
      // Defaults only - the page works without them
    }
  };

  const handleSelectFromDropdown = (product: Product) => {
    setSelectedProduct(product);
    setQuantity('');
    setCostPrice(product.warehouse_cost?.toString() || product.pro_cost?.toString() || '0');
    setSellingPrice(product.pro_price?.toString() || '0');
    setNameSearch(product.pro_name);
    setShowDropdown(false);
    applyLastSource(product.pro_id);
    showToast(`Product found: ${product.pro_name}`, 'success');
    setTimeout(() => document.getElementById('quantity-input')?.focus(), 100);
  };

  const handleBarcodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!barcode.trim()) { showToast('Please enter a barcode', 'error'); return; }
    if (searching) return;
    setSearching(true);

    try {
      const response = await fetch(`/api/products/searchbybarcode?barcode=${encodeURIComponent(barcode)}`, {
        method: 'GET', credentials: 'include',
      });

      if (response.ok) {
        const product = await response.json();
        if (product && product.pro_id) {
          if (!product.is_warehouse_product) {
            const result = await Swal.fire({
              title: 'Not a Warehouse Product',
              text: 'This product is not marked as warehouse product. Do you want to update it?',
              icon: 'warning',
              showCancelButton: true,
              confirmButtonText: 'Yes, Update',
              cancelButtonText: 'Cancel',
            });

            if (result.isConfirmed) {
              const updateResponse = await fetch(`/api/products/${product.pro_id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ is_warehouse_product: true }),
              });

              if (updateResponse.ok) {
                product.is_warehouse_product = true;
              } else {
                showToast('Failed to update product', 'error');
                setSearching(false);
                return;
              }
            } else {
              setSearching(false);
              return;
            }
          }

          setSelectedProduct(product);
          setQuantity('');
          setCostPrice(product.warehouse_cost?.toString() || product.pro_cost?.toString() || '0');
          setSellingPrice(product.pro_price?.toString() || '0');
          applyLastSource(product.pro_id);
          showToast(`Product found: ${product.pro_name}`, 'success');
          setTimeout(() => document.getElementById('quantity-input')?.focus(), 100);
        } else {
          showToast('Product not found. Please add product first.', 'error');
          setSelectedProduct(null);
        }
      } else {
        const errorData = await response.json();
        showToast(errorData.error || 'Error fetching product', 'error');
      }
    } catch {
      showToast('Error fetching product', 'error');
    } finally {
      setSearching(false);
      setBarcode('');
    }
  };

  const handleAddItem = () => {
    if (!selectedProduct) { showToast('Please select a product first', 'error'); return; }
    if (!selectedVendorId) { showToast('Please select a warehouse vendor', 'error'); return; }
    if (!quantity || parseInt(quantity) <= 0) { showToast('Quantity must be greater than 0', 'error'); return; }

    const qty = parseInt(quantity) || 0;
    const cost = parseFloat(costPrice) || 0;
    const vendor = vendors.find(v => v.id === selectedVendorId);

    const newItem: WarehouseStockInItem = {
      product_id: selectedProduct.pro_id,
      product_name: selectedProduct.pro_name,
      barcode: selectedProduct.pro_barcode,
      quantity: qty,
      cost_price: cost,
      selling_price: parseFloat(sellingPrice) || 0,
      total_cost: qty * cost,
      date: date,
      vendor_id: selectedVendorId,
      vendor_name: vendor?.name,
      batch_id: selectedBatch?.id,
      batch_no: selectedBatch?.batch_no,
    };

    if (selectedBatch) {
      if (savedLoading) { showToast('Loading the saved batch price, try again', 'error'); return; }
      if (!selectedBill) { showToast(`Add ${vendor?.name || 'the vendor'}'s bill to ${batchNo(selectedBatch.batch_no)} first`, 'error'); return; }
      if (cost <= 0) { showToast('Enter the cost from the bill', 'error'); return; }
      if (!(newItem.selling_price > 0)) { showToast('Selling price must be more than 0', 'error'); return; }
    }

    // Same product of the same vendor twice in one batch: one line (one barcode), qty added, latest cost / price
    const same = selectedBatch
      ? stockInItems.findIndex((i) => i.product_id === newItem.product_id && i.batch_id === newItem.batch_id && i.vendor_id === newItem.vendor_id)
      : -1;
    if (same >= 0) {
      const qtyTotal = stockInItems[same].quantity + qty;
      setStockInItems(stockInItems.map((item, i) => (i === same ? { ...newItem, quantity: qtyTotal, total_cost: qtyTotal * cost } : item)));
    } else {
      setStockInItems([...stockInItems, newItem]);
    }
    setSelectedProduct(null);
    setBarcode('');
    setNameSearch('');
    setQuantity('');
    setCostPrice('0');
    setSellingPrice('0');

    setTimeout(() => {
      if (searchMode === 'barcode') barcodeInputRef.current?.focus();
      else nameSearchRef.current?.focus();
    }, 100);

    showToast('Item added to list', 'success');
  };

  const handleRemoveItem = (index: number) => {
    setStockInItems(stockInItems.filter((_, i) => i !== index));
  };

  // Labels like the shop's, with the vendor name where the shop prints the price
  const fetchLabels = async (items: WarehouseStockInItem[]): Promise<any[]> => {
    const response = await fetch('/api/warehouse-stock?action=barcodes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(items.map(item => ({
        product_id: item.product_id,
        quantity: item.quantity,
        // Batch label: "Ali - Batch 001" under the name, batch barcode
        vendor_name: item.batch_no ? `${(item.vendor_name || '').trim()} - ${batchNo(item.batch_no)}` : item.vendor_name || '',
        batch_barcode: item.batch_barcode || null,
      }))),
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || errorData.detail || 'Failed to generate barcodes');
    }
    const data = await response.json();
    return data.zpl_commands || [];
  };

  const printLabels = async (items: WarehouseStockInItem[]) => {
    try {
      const zpl = await fetchLabels(items);
      if (zpl.length === 0) { showToast('No barcodes to print', 'error'); return; }
      if (await printZplLabels(zpl)) showToast('Barcodes printed successfully!', 'success');
    } catch (error) {
      showToast((error as Error).message || 'Error generating barcodes', 'error');
    }
  };

  const handlePrintBarcodesOnly = async () => {
    if (stockInItems.length === 0) { showToast('Please add at least one item', 'error'); return; }
    if (submitting) return;
    // The batch barcode is made when the Stock In is saved
    if (stockInItems.some(item => item.batch_id && !item.batch_barcode)) {
      showToast('Batch barcodes are made on save - use "Stock In + Print Barcodes"', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await printLabels(stockInItems);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStockIn = async (withBarcode = false) => {
    if (stockInItems.length === 0) { showToast('Please add at least one item', 'error'); return; }
    if (submitting) return;
    setSubmitting(true);

    try {
      let successCount = 0;
      let errorCount = 0;
      const errors: string[] = [];
      const succeeded: WarehouseStockInItem[] = [];
      const failed: WarehouseStockInItem[] = [];
      const overBill: Record<string, string> = {}; // batch label -> "stocked / invoice"

      for (const item of stockInItems) {
        try {
          const response = await fetch('/api/warehouse-stock?action=in', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              product_id: item.product_id,
              qty: item.quantity,
              vendor_id: item.vendor_id,
              cost_price: item.cost_price,
              ref: `W_IN_${new Date().toISOString().split('T')[0].replace(/-/g, '')}`,
              batch_id: item.batch_id || null,
              selling_price: item.batch_id ? item.selling_price : null,
            }),
          });

          if (response.ok) {
            const data = await response.json();
            successCount++;
            succeeded.push(data.batch_barcode ? { ...item, batch_barcode: data.batch_barcode } : item);
            // New batch line not copied to the other branch (it is made there on its first invoice)
            (data.branch_warnings || []).forEach((w: string) => showToast(`${item.product_name}: ${w}`, 'warning'));
            if (data.over_bill) {
              overBill[data.batch_label] =
                `Rs. ${Number(data.stocked_total).toLocaleString()} / Rs. ${Number(data.invoice_total).toLocaleString()}`;
            }
          } else {
            const errorData = await response.json();
            errors.push(`${item.product_name}: ${errorData.error || errorData.detail || 'Failed'}`);
            errorCount++;
            failed.push(item);
          }
        } catch {
          errors.push(`${item.product_name}: Network error`);
          errorCount++;
          failed.push(item);
        }
      }

      // Warning only - the stock is saved
      if (Object.keys(overBill).length > 0) {
        await Swal.fire({
          title: 'More than the bill',
          html: `<p>Stock in these batches is now more than their bill total:</p><div class="mt-2 text-left text-sm">${Object.entries(overBill).map(([label, amounts]) => `<p class="mt-1">• <b>${label}</b>: ${amounts}</p>`).join('')}</div>`,
          icon: 'warning',
          confirmButtonText: 'OK',
        });
      }

      if (successCount > 0 && errorCount > 0) {
        const swalResult = await Swal.fire({
          title: 'Stock In Partially Failed',
          html: `<p>Successfully added: ${successCount} product(s)</p><p class="mt-2 text-red-600">Failed: ${errorCount} product(s)</p><div class="mt-2 text-left text-sm">${errors.map(e => `<p class="mt-1">• ${e}</p>`).join('')}</div>`,
          icon: 'warning',
          confirmButtonText: withBarcode ? 'Print Barcodes (added only)' : 'OK',
          showCancelButton: withBarcode, cancelButtonText: 'Close',
        });
        // Only the failed items stay in the list for a retry
        setStockInItems(failed);
        if (withBarcode && swalResult.isConfirmed) await printLabels(succeeded);
      } else if (successCount > 0) {
        if (withBarcode) {
          const swalResult = await Swal.fire({
            title: 'Success!', text: `Stock added for ${successCount} product(s).`, icon: 'success',
            showCancelButton: true, confirmButtonText: 'Print Barcodes', cancelButtonText: 'Close',
          });
          if (swalResult.isConfirmed) await printLabels(succeeded);
        } else {
          Swal.fire({ title: 'Success!', text: `Stock added for ${successCount} product(s).`, icon: 'success', timer: 2000, timerProgressBar: true, showConfirmButton: false });
        }
        setStockInItems([]);
        router.push('/warehouse-stock');
      } else {
        Swal.fire({
          title: 'Stock In Failed',
          html: `<p>Failed to add stock for ${errorCount} product(s)</p><div class="mt-2 text-left text-sm">${errors.map(e => `<p class="mt-1">• ${e}</p>`).join('')}</div>`,
          icon: 'error', confirmButtonText: 'OK',
        });
      }
    } catch {
      showToast('Failed to add stock', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const totalUnits = stockInItems.reduce((sum, item) => sum + item.quantity, 0);
  const totalCost = stockInItems.reduce((sum, item) => sum + item.total_cost, 0);

  return (
    <div className="p-2 py-5">
      <PageHeader title="Warehouse Stock In" />

      <div className="mb-4">
        <button onClick={() => router.push('/warehouse-stock')} title="Back" aria-label="Back"
                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-700 transition-colors">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>
      </div>

      {/* Search Section */}
      <div className="regal-card md:p-4 p-2 mb-6">
        {/* Mode Tabs */}
        <div className="flex gap-1 mb-4 bg-gray-100 rounded-lg p-1 w-fit">
          <button
            onClick={() => setSearchMode('barcode')}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-all duration-200 ${
              searchMode === 'barcode'
                ? 'bg-regal-yellow text-regal-black shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
            </svg>
            Scan Barcode
          </button>
          <button
            onClick={() => setSearchMode('name')}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-all duration-200 ${
              searchMode === 'name'
                ? 'bg-regal-yellow text-regal-black shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            Search by Name
          </button>
        </div>

        {/* Barcode Mode */}
        {searchMode === 'barcode' && (
          <div>
            <p className="text-sm text-gray-500 mb-3">Scan or type barcode and press Enter / Search</p>
            <form onSubmit={handleBarcodeSubmit} className="flex gap-3">
              <div className="relative flex-grow">
                <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                  <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
                  </svg>
                </div>
                <input
                  ref={barcodeInputRef}
                  type="text"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="Scan or enter barcode..."
                  className="regal-input w-full pl-10"
                  autoFocus
                />
              </div>
              <button
                type="submit"
                disabled={searching}
                className={`regal-btn flex items-center justify-center min-w-[120px] transition-all ${
                  searching ? 'bg-regal-yellow/50 cursor-not-allowed text-regal-black/60' : 'bg-regal-yellow text-regal-black'
                }`}
              >
                {searching ? (
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-regal-black/30 border-t-regal-black rounded-full animate-spin"></div>
                    <span>Searching</span>
                  </div>
                ) : 'Search'}
              </button>
            </form>
          </div>
        )}

        {/* Name Search Mode */}
        {searchMode === 'name' && (
          <div>
            <p className="text-sm text-gray-500 mb-3">
              Type at least 2 characters — only
              <span className="mx-1 inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-700">Warehouse</span>
              products will appear
            </p>
            <div className="relative">
              <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none z-10">
                {nameSearching ? (
                  <div className="w-4 h-4 border-2 border-gray-300 border-t-regal-black rounded-full animate-spin"></div>
                ) : (
                  <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                )}
              </div>
              <input
                ref={nameSearchRef}
                type="text"
                value={nameSearch}
                onChange={(e) => { setNameSearch(e.target.value); if (selectedProduct) setSelectedProduct(null); }}
                onFocus={() => { if (searchResults.length > 0) setShowDropdown(true); }}
                placeholder="Type warehouse product name..."
                className="regal-input w-full pl-10 pr-10"
                autoFocus
                autoComplete="off"
              />
              {nameSearch && (
                <button
                  type="button"
                  onClick={() => { setNameSearch(''); setSearchResults([]); setShowDropdown(false); setSelectedProduct(null); nameSearchRef.current?.focus(); }}
                  className="absolute inset-y-0 right-3 flex items-center text-gray-400 hover:text-gray-600"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}

              {/* Dropdown */}
              {showDropdown && (
                <div
                  ref={dropdownRef}
                  onScroll={handleDropdownScroll}
                  className="absolute top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-xl z-50 max-h-72 overflow-y-auto"
                >
                  {searchResults.length === 0 ? (
                    <div className="px-4 py-6 text-center text-gray-500 text-sm">No warehouse products found</div>
                  ) : (
                    <>
                      <div className="px-3 py-2 bg-gray-50 border-b border-gray-100">
                        <span className="text-xs font-medium text-gray-500 uppercase tracking-wider">
                          {searchTotal > searchResults.length
                            ? `Showing ${searchResults.length} of ${searchTotal} warehouse products`
                            : `${searchResults.length} warehouse product${searchResults.length !== 1 ? 's' : ''} found`}
                        </span>
                      </div>
                      {searchResults.map((product) => (
                        <button
                          key={product.pro_id}
                          type="button"
                          onClick={() => handleSelectFromDropdown(product)}
                          className="w-full px-4 py-3 text-left hover:bg-amber-50 border-b border-gray-50 last:border-0 transition-colors group"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-gray-900 group-hover:text-regal-black truncate text-sm">
                                  {product.pro_name}
                                </span>
                                <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-700">
                                  Warehouse
                                </span>
                              </div>
                              <div className="flex items-center gap-3 mt-1">
                                <span className="text-xs text-gray-400">#{product.pro_barcode}</span>
                                <span className="text-xs text-gray-400">•</span>
                                <span className="text-xs text-gray-500">
                                  Shop Stock: <span className={`font-medium ${product.stock <= 0 ? 'text-red-500' : 'text-green-600'}`}>{product.stock}</span>
                                </span>
                                <span className="text-xs text-gray-400">•</span>
                                <span className="text-xs text-gray-500">
                                  Warehouse Stock: <span className="font-medium text-blue-600">{product.warehouse_stock || 0}</span>
                                </span>
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              <div className="text-sm font-semibold text-gray-800">Rs. {product.pro_price?.toLocaleString()}</div>
                              <div className="text-xs text-gray-400 mt-0.5">
                                W.Cost: Rs. {(product.warehouse_cost || product.pro_cost)?.toLocaleString()}
                              </div>
                            </div>
                          </div>
                        </button>
                      ))}
                      {loadingMore && (
                        <div className="px-4 py-3 text-center text-gray-500 text-sm">Loading...</div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {nameSearch.length > 0 && nameSearch.length < 2 && (
              <p className="text-xs text-amber-600 mt-1.5 flex items-center gap-1">
                <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                </svg>
                Type at least 2 characters to search
              </p>
            )}
          </div>
        )}
      </div>

      {/* Product Details Form */}
      {selectedProduct && (
        <div className="regal-card mb-6 !p-2 md:!p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">Product Details</h3>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-700 border border-blue-200">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
              </svg>
              Warehouse Product
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1">Product</label>
              <input type="text" value={selectedProduct.pro_name} disabled className="regal-input w-full bg-gray-100" />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">
                Current Warehouse Stock
              </label>
              <input
                type="text"
                value={selectedProduct.warehouse_stock || 0}
                disabled
                className="regal-input w-full bg-gray-100"
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Batch</label>
              <select
                value={selectedBatchId}
                onChange={(e) => setSelectedBatchId(e.target.value)}
                className="regal-input w-full"
              >
                {allOpenBatches.map((b) => (
                  <option key={b.id} value={b.id}>{batchOption(b)}</option>
                ))}
                <option value="">No batch (old way)</option>
              </select>
              {allOpenBatches.length === 0 && (
                <p className="text-xs text-gray-500 mt-1">No open batch - make one on Warehouse Batches.</p>
              )}
              {lastSource && (
                // Amber when the chosen vendor is not where it came from last time
                <p className={`text-xs mt-1 ${selectedVendorId && selectedVendorId !== lastSource.warehouse_vendor_id ? 'text-amber-700' : 'text-gray-500'}`}>
                  Last time: {lastSource.batch_no ? `${batchNo(lastSource.batch_no)} · ` : ''}
                  {vendors.find((v) => v.id === lastSource.warehouse_vendor_id)?.name || ''}
                </p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Warehouse Vendor *</label>
              <select
                value={selectedVendorId}
                onChange={(e) => setSelectedVendorId(e.target.value)}
                className="regal-input w-full"
                required
              >
                <option value="">Select Vendor</option>
                {vendors.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>{vendorLabel(vendor)}</option>
                ))}
              </select>
              {vendors.length === 0 && (
                <p className="text-xs text-red-600 mt-1">No warehouse vendors found.</p>
              )}
              {/* The vendor's bill in the batch: added once, when its goods of this lot arrive
                  (its figures show on Warehouse Batches; "more than the bill" warns on save) */}
              {selectedBatch && selectedVendorId && !selectedBill && (
                <div className="mt-1 p-2 bg-yellow-50 border border-yellow-200 rounded text-xs flex items-center justify-between gap-2">
                  <span>Not in {batchNo(selectedBatch.batch_no)} yet</span>
                  <button type="button" onClick={() => setBillModalOpen(true)} className="regal-btn bg-regal-yellow text-regal-black !px-2 !py-1 text-xs whitespace-nowrap">
                    + Add bill
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Quantity *</label>
              <input
                id="quantity-input"
                type="number"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="regal-input w-full"
                min="1"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Warehouse Cost (Rs.) *</label>
              {savedLine ? (
                <input type="text" value={costPrice} readOnly className="regal-input w-full bg-gray-100 cursor-not-allowed" />
              ) : (
                <input
                  type="number"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  className="regal-input w-full"
                  step="any"
                  min="0.01"
                  required
                />
              )}
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Selling Price (Rs.)</label>
              {savedLine && selectedBatch ? (
                <>
                  <input type="text" value={sellingPrice} readOnly className="regal-input w-full bg-gray-100 cursor-not-allowed" />
                  <p className="text-xs text-gray-500 mt-1">
                    🔒 Saved in {batchNo(selectedBatch.batch_no)} · {savedLine.barcode}
                  </p>
                </>
              ) : selectedBill ? (
                <>
                  <input
                    type="number"
                    value={sellingPrice}
                    onChange={(e) => { setSellingPrice(e.target.value); setSellingEdited(true); }}
                    className="regal-input w-full"
                    min="1"
                    step="1"
                  />
                  {prices && (
                    <p className="text-xs text-gray-500 mt-1" title={batchPriceBreakdown(parseFloat(costPrice), selectedBill).full}>
                      {batchPriceBreakdown(parseFloat(costPrice), selectedBill).short}
                      {sellingEdited && Number(sellingPrice) !== prices.selling && (
                        <button type="button" onClick={() => setSellingEdited(false)} className="ml-2 text-blue-600 hover:underline">
                          Use Rs. {prices.selling.toLocaleString()}
                        </button>
                      )}
                    </p>
                  )}
                </>
              ) : (
                <input
                  type="text"
                  value={sellingPrice}
                  disabled
                  className="regal-input w-full bg-gray-100"
                />
              )}
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="regal-input w-full"
              />
            </div>
          </div>

          {quantity && parseFloat(costPrice) > 0 && (
            <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2">
              <svg className="w-4 h-4 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 11h.01M12 11h.01M15 11h.01M12 7h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
              </svg>
              <span className="text-sm text-amber-800">
                Total Cost: <strong>Rs. {(parseInt(quantity || '0') * parseFloat(costPrice || '0')).toLocaleString()}</strong>
                <span className="mx-2 text-amber-400">|</span>
                {parseInt(quantity || '0')} units × Rs. {parseFloat(costPrice || '0').toLocaleString()}
              </span>
            </div>
          )}

          <div className="mt-4 flex gap-2">
            <button onClick={handleAddItem} className="regal-btn bg-regal-yellow text-regal-black flex items-center gap-2">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Add to List
            </button>
            <button
              onClick={() => {
                setSelectedProduct(null);
                setBarcode('');
                setNameSearch('');
                setQuantity('');
                setCostPrice('0');
                setSellingPrice('0');
                if (searchMode === 'barcode') barcodeInputRef.current?.focus();
                else nameSearchRef.current?.focus();
              }}
              className="regal-btn bg-gray-200 text-gray-700 hover:bg-gray-300"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Items Table */}
      {stockInItems.length > 0 && (
        <div className="regal-card mb-6 !p-2 md:!p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">Items to Stock In</h3>
            <div className="text-sm text-gray-500">
              <span className="font-semibold text-regal-black">{stockInItems.length}</span> item{stockInItems.length !== 1 ? 's' : ''}
              <span className="mx-1.5 text-gray-300">|</span>
              <span className="font-semibold text-regal-black">{totalUnits}</span> units
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-xs text-gray-500 uppercase tracking-wider font-semibold">
                  <th className="px-4 py-3 text-left">#</th>
                  <th className="px-4 py-3 text-left">Product</th>
                  <th className="px-4 py-3 text-left">Vendor</th>
                  <th className="px-4 py-3 text-left">Batch</th>
                  <th className="px-4 py-3 text-center">Qty</th>
                  <th className="px-4 py-3 text-right">Warehouse Cost</th>
                  <th className="px-4 py-3 text-right">Selling</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {stockInItems.map((item, index) => (
                  <tr key={index} className="hover:bg-gray-50 text-sm transition-colors">
                    <td className="px-4 py-3 text-gray-400 text-xs">{index + 1}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">{item.product_name}</div>
                      <div className="text-xs text-gray-400 mt-0.5">{item.barcode}</div>
                    </td>
                    <td className="px-4 py-3 text-gray-700">{item.vendor_name || '-'}</td>
                    <td className="px-4 py-3 text-gray-700 whitespace-nowrap">{item.batch_no ? batchNo(item.batch_no) : '-'}</td>
                    <td className="px-4 py-3 text-center">
                      <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-amber-100 text-amber-800 font-semibold text-sm">
                        {item.quantity}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-gray-700">Rs. {item.cost_price.toLocaleString()}</td>
                    <td className="px-4 py-3 text-right text-gray-700">{item.batch_id ? `Rs. ${item.selling_price.toLocaleString()}` : '-'}</td>
                    <td className="px-4 py-3 text-right font-semibold text-gray-900">Rs. {item.total_cost.toLocaleString()}</td>
                    <td className="px-4 py-3 text-center">
                      <button
                        onClick={() => handleRemoveItem(index)}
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
              <tfoot>
                <tr className="bg-gray-50 border-t-2 border-gray-200 font-semibold text-sm">
                  <td colSpan={7} className="px-4 py-3 text-right text-gray-600">Grand Total ({totalUnits} units):</td>
                  <td className="px-4 py-3 text-right text-lg font-bold text-regal-black">Rs. {totalCost.toLocaleString()}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            {/* Same buttons as the shop Stock In page */}
            <button
              onClick={handlePrintBarcodesOnly}
              disabled={submitting}
              className="regal-btn bg-regal-yellow text-regal-black disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 w-full sm:w-auto"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
              </svg>
              {submitting ? 'Processing...' : 'Print Barcodes Only'}
            </button>
            <button
              onClick={() => handleStockIn(true)}
              disabled={submitting}
              className="regal-btn bg-green-600 text-white disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 w-full sm:w-auto"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              {submitting ? 'Processing...' : 'Stock In + Print Barcodes'}
            </button>
            <button
              onClick={() => setStockInItems([])}
              disabled={submitting}
              className="regal-btn bg-gray-200 text-gray-700 hover:bg-gray-300 disabled:opacity-50 w-full sm:w-auto"
            >
              Clear All
            </button>
          </div>
        </div>
      )}

      <VendorBillModal
        isOpen={billModalOpen}
        onClose={() => setBillModalOpen(false)}
        batch={selectedBatch}
        bill={selectedBill}
        vendorId={selectedVendorId}
        vendorName={vendors.find((v) => v.id === selectedVendorId)?.name || ''}
        onSaved={replaceBatch}
      />

      {/* Empty state */}
      {stockInItems.length === 0 && !selectedProduct && (
        <div className="regal-card p-8 text-center">
          <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
            </svg>
          </div>
          <p className="text-gray-500 text-sm">No items added yet.</p>
          <p className="text-gray-400 text-xs mt-1">
            {searchMode === 'barcode' ? 'Scan a barcode above to add warehouse products.' : 'Search warehouse product by name above to get started.'}
          </p>
        </div>
      )}
    </div>
  );
};

export default WarehouseStockInPage;
