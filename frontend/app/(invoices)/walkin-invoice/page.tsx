'use client';

import React, { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import { useToast } from '@/components/ui/Toast';
import ProofImagePicker from '@/components/ProofImagePicker';
import { isOnlineMethod, saveCashierComment, uploadProofImages } from '@/lib/paymentMethods';
import { PLAIN_BOX } from '@/components/CartNumberInputs';
import Swal from 'sweetalert2';
import { useRouter } from 'next/navigation';
import { Product as ProductAPI } from '@/lib/api/products';
import AddCustomerModal from '@/components/AddCustomerModal';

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

interface Customer {
  cus_id: string;
  cus_name: string;
  cus_phone: string;
}

interface Salesman {
  sal_id: string;
  sal_name: string;
}

// Today's date on this computer (Pakistan time), YYYY-MM-DD. toISOString() gives the
// UTC date, which is still yesterday between midnight and 5 am.
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// "Walk-in", "Walk in", "Walkin", "Walking" - spaces / dashes ignored.
const isWalkInName = (name: string) => (name || '').toLowerCase().replace(/[^a-z]/g, '').includes('walkin');

/**
 * Customer picker - same as the Batch page vendor picker: the field is the search box,
 * the list opens below with "+ Create customer" on top (opens the Add Customer pop-up).
 */
function CustomerPicker({ value, customers, onChange, onCreate }: {
  value: string;
  customers: Customer[];
  onChange: (id: string) => void;
  onCreate: (typedName: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [typing, setTyping] = useState(false); // false = box shows the selected name (highlighted)
  const [at, setAt] = useState(-1);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  });

  const chosen = customers.find((c) => c.cus_id === value);
  const term = typing ? q.trim().toLowerCase() : '';
  const shown = customers.filter((c) =>
    c.cus_name.toLowerCase().includes(term) || (c.cus_phone || '').toLowerCase().includes(term));

  function close() {
    setOpen(false);
    setQ('');
    setTyping(false);
    setAt(-1);
  }

  const pick = (id: string) => {
    onChange(id);
    close();
  };

  const create = () => {
    onCreate(typing ? q.trim() : '');
    close();
  };

  return (
    <div ref={box} className="relative">
      <input
        role="combobox"
        aria-expanded={open}
        value={typing ? q : chosen ? chosen.cus_name : ''}
        placeholder="Search or create customer"
        onFocus={(e) => {
          setOpen(true);
          e.target.select(); // selected name highlighted; typing replaces it
        }}
        onClick={(e) => {
          if (!open) e.currentTarget.select();
          setOpen(true);
        }}
        onChange={(e) => {
          setQ(e.target.value);
          setTyping(true);
          setOpen(true);
          setAt(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            close();
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setAt(Math.min(at + 1, shown.length - 1));
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            setAt(Math.max(at - 1, -1));
          }
          if (e.key === 'Enter' && open) {
            e.preventDefault();
            if (at >= 0 && shown[at]) pick(shown[at].cus_id);
            else if (shown.length === 1 && term) pick(shown[0].cus_id);
            else create();
          }
        }}
        className="regal-input w-full pr-8"
      />
      <span aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[10px] text-gray-500">
        ▼
      </span>
      {open && (
        <div role="listbox" className="absolute top-[calc(100%+2px)] left-0 right-0 z-40 max-h-72 overflow-auto bg-white border rounded-lg shadow-lg">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={create}
            className="w-full text-left px-4 py-3 border-b font-medium text-regal-black bg-yellow-200 hover:bg-yellow-100"
          >
            + Create customer
          </button>
          {shown.map((c, i) => (
            <button
              key={c.cus_id}
              type="button"
              role="option"
              aria-selected={c.cus_id === value}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(c.cus_id)}
              onMouseEnter={() => setAt(i)}
              className={`w-full flex justify-between items-center px-4 py-2.5 text-left text-sm ${i === at ? 'bg-gray-200' : ''}`}
            >
              <span className="truncate">{c.cus_name}</span>
              {c.cus_id === value && <span className="text-green-600">✓</span>}
            </button>
          ))}
          {!shown.length && (
            <div className="px-4 py-2 text-sm text-gray-500">{term ? 'No match. Use Create above.' : 'No customers yet. Use Create above.'}</div>
          )}
        </div>
      )}
    </div>
  );
}

interface Product {
  id?: string;
  pro_id?: string;
  product_batch_id?: string | null;
  batch_label?: string | null; // "Batch 001" / "Old Stock"; none for a product without batches
  product_name?: string;
  category?: string;
  price?: number;
  cost?: number;
  stock_level?: number;
  stock?: number;
  barcode?: string;
  pro_barcode?: string;
}

interface CartItem {
  id: string;
  product_batch_id?: string | null;
  batch_label?: string | null;
  product_name: string;
  category: string;
  unit_price: number;
  quantity: number;
  price: number;
  discount: number;
  total: number;
  barcode: string;
  stock: number; // available stock when added, caps quantity edits in the cart
  unit_discount: number; // discount per piece, so quantity edits rescale item discount
}

// Cart cell that looks like plain text; shows the yellow theme box only while focused.
// Each keystroke commits if onCommit accepts it; on blur it falls back to the committed value.
const EditableCell = ({
  value,
  onCommit,
  step,
  className = '',
}: {
  value: number;
  onCommit: (raw: string) => void;
  step?: string;
  className?: string;
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      step={step}
      value={draft ?? String(value)}
      onFocus={(e) => {
        setDraft(String(value));
        e.target.select();
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        onCommit(e.target.value);
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      onWheel={(e) => e.currentTarget.blur()}
      className={`w-20 ${PLAIN_BOX} ${className}`}
    />
  );
};

// Helper function: Convert base64 to blob (same as customer invoice)
const base64ToBlob = (base64: string, mimeType: string) => {
  const byteCharacters = atob(base64);
  const byteNumbers = new Array(byteCharacters.length);
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i);
  }
  const byteArray = new Uint8Array(byteNumbers);
  return new Blob([byteArray], { type: mimeType });
};

const WalkInInvoicePage: React.FC = () => {
  const router = useRouter();
  const { showToast } = useToast();

  // User role state for role-based access control
  const [userRole, setUserRole] = useState<string | null>(null);
  const [roleLoading, setRoleLoading] = useState(true);

  // PDF viewing state
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string>('');
  const [billType, setBillType] = useState<string>('SALE RECEIPT');

  // Customer and Salesman state
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [salesmans, setSalesmans] = useState<Salesman[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<string>('');
  const walkInIdRef = useRef<string>(''); // remembered once, re-selected after every bill
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [selectedSalesman, setSelectedSalesman] = useState<string>('');

  // Search and selection state
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [defaultProducts, setDefaultProducts] = useState<Product[]>([]);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);

  // Tracks the latest search box value so a delayed "not found" check can tell
  // if the user has already moved on before firing its alert
  const latestSearchTermRef = useRef('');
  const zeroStockCheckTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Search / scan progress shown under the search boxes, so a slow answer (system
  // waking up after a quiet gap) never looks like a frozen page. Calm wording only:
  // no "server" / "error" for the cashier.
  const [scanStatus, setScanStatus] = useState<'idle' | 'loading' | 'slow' | 'failed' | 'offline'>('idle');
  const scanRequestRef = useRef(0); // only the latest search may change scanStatus

  // Item form state
  const [unitPrice, setUnitPrice] = useState<number | ''>('');
  const [quantity, setQuantity] = useState<number | ''>('');
  const [price, setPrice] = useState<number>(0);
  const [discount, setDiscount] = useState<number>(0);

  // Cart state
  const [selectedItems, setSelectedItems] = useState<CartItem[]>([]);
  // Latest cart, so back-to-back scans each see the previous scan's result
  const selectedItemsRef = useRef<CartItem[]>([]);
  selectedItemsRef.current = selectedItems;

  // Payment state
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [amountPaid, setAmountPaid] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState<string>(localToday());
  const [submitting, setSubmitting] = useState(false);
  const [proofFiles, setProofFiles] = useState<File[]>([]); // screenshots of an online payment
  const [proofComment, setProofComment] = useState(''); // cashier comment of the online payment (optional)
  const [manualDiscount, setManualDiscount] = useState<number>(0); // Manual discount at payment time

  // Idempotency: identifies one checkout attempt so a lost-response retry (or a
  // resubmit after a page refresh) is recognized by the backend instead of creating
  // a duplicate invoice. Cleared as soon as create() confirms success (returns an
  // invoice_id) — after that point there's no more duplicate-creation risk.
  const idempotencyKeyRef = useRef<string | null>(null);
  const WALKIN_PENDING_KEY_STORAGE = 'walkin-invoice-pending-key';
  // True while resolving a leftover pending key from localStorage on page load (see
  // the mount effect below). Submit stays disabled until this resolves, otherwise a
  // fresh submit could race the recovery check.
  const [checkingPendingInvoice, setCheckingPendingInvoice] = useState(false);
  const [pendingCheckError, setPendingCheckError] = useState(false);
  // True while fetchAndShowReceipt() is in flight — shows a full-screen blurred
  // loading overlay so the cashier isn't left staring at a blank screen while the
  // PDF (a separate, sometimes-slow call) is generated and fetched.
  const [loadingReceipt, setLoadingReceipt] = useState(false);

  // Separate from the idempotency key above: once create() succeeds there's no more
  // duplicate risk, but the receipt (PDF) step is a second, independent call that can
  // still fail or be interrupted by a refresh. This remembers "invoice X exists but its
  // receipt hasn't been shown yet" so a refresh can quietly recover it — unlike the
  // idempotency key, this never blocks Submit, since there's nothing ambiguous to guard.
  const WALKIN_LAST_CREATED_STORAGE = 'walkin-invoice-last-created';

  // Stock view modal
  const [showStockModal, setShowStockModal] = useState(false);
  const [stockSearchTerm, setStockSearchTerm] = useState('');
  const [stockProducts, setStockProducts] = useState<ProductAPI[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  // Today sales state
  const [todaySales, setTodaySales] = useState<any[]>([]);
  const [showTodaySalesModal, setShowTodaySalesModal] = useState(false);
  const [todaySalesReport, setTodaySalesReport] = useState<any>(null);

  // Opening/Closing state
  const [showOpeningModal, setShowOpeningModal] = useState(false);
  const [showClosingModal, setShowClosingModal] = useState(false);
  const [openingAmount, setOpeningAmount] = useState<string>('');
  const [closingAmount, setClosingAmount] = useState<string>('');
  const [openingNote, setOpeningNote] = useState<string>('');
  const [closingNote, setClosingNote] = useState<string>('');
  const [todayTotalSales, setTodayTotalSales] = useState<number>(0);
  const [todayCashSales, setTodayCashSales] = useState<number>(0);
  const [isOpeningDone, setIsOpeningDone] = useState(false);
  const [isClosingDone, setIsClosingDone] = useState(false);
  const [openingData, setOpeningData] = useState<any>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Calculate totals
  const totalAmount = selectedItems.reduce((sum, item) => sum + item.price, 0); // Sum of prices before discount
  const itemDiscount = selectedItems.reduce((sum, item) => sum + item.discount, 0); // Sum of item discounts
  const totalDiscount = itemDiscount + manualDiscount; // Total discount (item + manual)
  const finalAmount = totalAmount - totalDiscount; // Final amount after discount

  // Fetch products for search from stock API (only products with stock > 0)
  const fetchProducts = async (search: string) => {
    const requestNo = ++scanRequestRef.current;
    const isLatest = () => requestNo === scanRequestRef.current;
    if (!search.trim()) {
      setSearchResults([]);
      setScanStatus('idle');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setScanStatus('offline');
      return;
    }

    setScanStatus('loading');
    const slowTimer = setTimeout(() => {
      if (isLatest()) setScanStatus('slow');
    }, 5000);

    try {
      // Use stock API with search_string parameter (same as stock page)
      const params = new URLSearchParams();
      params.append('search_string', search);
      params.append('limit', '500');
      params.append('batch_lines', 'true'); // each batch its own line (barcode / price / stock)

      const response = await fetch(`/api/stock/viewstock?${params.toString()}`, {
        method: 'GET',
        credentials: 'include',
        signal: AbortSignal.timeout(25000), // no answer in 25 s: tell the cashier to scan again
      });

      if (!response.ok) {
        // 401 is handled by the login redirect; anything else: ask to scan again
        if (isLatest() && response.status !== 401) setScanStatus('failed');
        return;
      }

      if (response.ok) {
        const data = await response.json();
        if (isLatest()) setScanStatus('idle');
        // Filter only products with stock > 0
        const products = (data.data || data.products || []).filter((p: any) => (p.stock_level || p.stock || 0) > 0);

        // Whole barcode scanned/pasted: add 1 piece straight to the cart
        const code = search.trim().toLowerCase();
        const scanned = products.find((p: Product) => (p.barcode || p.pro_barcode || '').trim().toLowerCase() === code);
        if (scanned) {
          if (latestSearchTermRef.current.trim().toLowerCase() === code) {
            addScannedProduct(scanned);
          }
          return;
        }

        setSearchResults(products);

        // Nothing came back with stock > 0 for this search - figure out why
        // (product exists but stock is 0, vs. no such product/barcode at all)
        if (zeroStockCheckTimeout.current) {
          clearTimeout(zeroStockCheckTimeout.current);
        }
        if (products.length === 0 && search.trim().length >= 2) {
          zeroStockCheckTimeout.current = setTimeout(() => {
            checkZeroStockOrMissing(search);
          }, 300);
        }
      }
    } catch (error) {
      console.error('Error fetching products:', error);
      if (isLatest()) {
        setScanStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'failed');
      }
    } finally {
      clearTimeout(slowTimer);
    }
  };

  // Internet back: clear the "No internet connection" line
  useEffect(() => {
    const onOnline = () => setScanStatus((s) => (s === 'offline' ? 'idle' : s));
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  // Line under the search boxes: what the search / scan is doing right now
  const scanStatusLine = scanStatus === 'idle' ? null : (
    <p
      className={`mt-1 text-xs flex items-center gap-1.5 ${
        scanStatus === 'loading' || scanStatus === 'slow' ? 'text-gray-600' : 'text-amber-700'
      }`}
    >
      {(scanStatus === 'loading' || scanStatus === 'slow') && (
        <span className="inline-block w-3 h-3 border-2 border-gray-300 border-t-regal-black rounded-full animate-spin" />
      )}
      {scanStatus === 'loading' && 'Searching...'}
      {scanStatus === 'slow' && 'Please wait, loading...'}
      {scanStatus === 'failed' && 'Taking longer than usual. Please check the internet connection and scan again.'}
      {scanStatus === 'offline' && 'No internet connection. Please check the internet and scan again.'}
    </p>
  );



  // Called after the user stops typing/scanning when a stock search comes back empty.
  // Distinguishes "product exists but stock is 0" from "no such product/barcode exists".
  const checkZeroStockOrMissing = async (search: string) => {
    // User has already changed the search box - this check is stale, skip it
    if (latestSearchTermRef.current.trim() !== search.trim()) {
      return;
    }

    try {
      const params = new URLSearchParams();
      params.append('search_string', search);
      params.append('limit', '10');

      const response = await fetch(`/api/products?${params.toString()}`, {
        method: 'GET',
        credentials: 'include',
      });

      if (!response.ok) return;

      // Bail out if the user moved on while this request was in flight
      if (latestSearchTermRef.current.trim() !== search.trim()) {
        return;
      }

      const data = await response.json();
      const matches = data.data || data.products || [];

      if (matches.length > 0) {
        const names = matches
          .map((p: any) => p.pro_name || p.product_name)
          .filter(Boolean)
          .join(', ');
        Swal.fire({
          icon: 'warning',
          title: 'Out of Stock',
          text: `${names || 'This product'} currently has zero stock available.`,
          confirmButtonColor: '#f59e0b',
        }).then(() => {
          // Only clear if the user hasn't already started typing a new search
          if (latestSearchTermRef.current.trim() === search.trim()) {
            setSearchTerm('');
            setSearchResults([]);
          }
        });
      } else {
        Swal.fire({
          icon: 'error',
          title: 'Product Not Found',
          text: `No product or barcode matching "${search}" exists in the system.`,
          confirmButtonColor: '#ef4444',
        }).then(() => {
          if (latestSearchTermRef.current.trim() === search.trim()) {
            setSearchTerm('');
            setSearchResults([]);
          }
        });
      }
    } catch (error) {
      console.error('Error checking product existence:', error);
    }
  };

  // Fetch user role on mount for role-based access control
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

  // Keep a ref of the latest search box value (used by the delayed not-found check below)
  useEffect(() => {
    latestSearchTermRef.current = searchTerm;
  }, [searchTerm]);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchProducts(searchTerm);
    }, 500);

    return () => clearTimeout(timer);
  }, [searchTerm]);

  // The page is often left open overnight: when the day changes, move the bill date
  // to the new day (unless the cashier picked another date on purpose) and re-check
  // today's opening / closing, so new bills never get yesterday's date.
  const pageDayRef = useRef(localToday());
  useEffect(() => {
    const checkDayChange = () => {
      const today = localToday();
      const previous = pageDayRef.current;
      if (today === previous) return;
      pageDayRef.current = today;
      setPaymentDate((current) => (current === previous ? today : current));
      checkOpeningStatus();
      checkClosingStatus();
    };
    const timer = setInterval(checkDayChange, 60 * 1000);
    window.addEventListener('focus', checkDayChange);
    document.addEventListener('visibilitychange', checkDayChange);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', checkDayChange);
      document.removeEventListener('visibilitychange', checkDayChange);
    };
  }, []);

  // Fetch default products on mount
  useEffect(() => {
    fetchDefaultProducts();
    fetchCustomers();
    fetchSalesmans();
    checkOpeningStatus();
    checkClosingStatus();
  }, []);

  // Fetch a receipt PDF for an already-created invoice and show it. This is a plain
  // read (no side effects), so unlike the create step it's always safe to retry.
  const fetchAndShowReceipt = async (invoiceId: string, billTypeLabel: string): Promise<boolean> => {
    setLoadingReceipt(true);
    try {
      const res = await fetch(
        `/api/walkin-invoices/${invoiceId}/receipt?bill_type=${encodeURIComponent(billTypeLabel)}`,
        // A stalled connection (e.g. internet drops mid-request) can otherwise hang
        // indefinitely — fetch() doesn't fail on its own until the request settles,
        // so without this the loading overlay could get stuck forever.
        { method: 'GET', credentials: 'include', signal: AbortSignal.timeout(20000) }
      );
      if (!res.ok) return false;
      const data = await res.json();
      const pdfBlob = base64ToBlob(data.pdf, 'application/pdf');
      setPdfUrl(URL.createObjectURL(pdfBlob));
      setBillType(billTypeLabel);
      setShowPdfModal(true);
      return true;
    } catch {
      return false;
    } finally {
      setLoadingReceipt(false);
    }
  };

  // On load, resolve any "pending" checkout attempt left over from a previous visit
  // (its response never arrived — e.g. lost connection or the page was refreshed
  // mid-submit). We never guess from cart content — we ask the backend for the
  // authoritative outcome, then clear the pending key either way. Submit stays
  // disabled until this resolves so a fresh submit can't race it.
  const resolvePendingInvoice = async () => {
    let pendingKey: string | null = null;
    try {
      pendingKey = localStorage.getItem(WALKIN_PENDING_KEY_STORAGE);
    } catch {
      pendingKey = null;
    }
    if (!pendingKey) return;

    setCheckingPendingInvoice(true);
    setPendingCheckError(false);
    try {
      const res = await fetch(`/api/walkin-invoices/by-idempotency-key/${pendingKey}`, {
        method: 'GET',
        credentials: 'include',
      });

      if (res.status === 404) {
        // That attempt never actually reached the database — safe to discard.
        idempotencyKeyRef.current = null;
        try { localStorage.removeItem(WALKIN_PENDING_KEY_STORAGE); } catch { /* ignore */ }
        setCheckingPendingInvoice(false);
        return;
      }

      if (!res.ok) {
        // Ambiguous (server error) — don't guess, let the user retry the check.
        setPendingCheckError(true);
        setCheckingPendingInvoice(false);
        return;
      }

      const data = await res.json();
      idempotencyKeyRef.current = null;
      try { localStorage.removeItem(WALKIN_PENDING_KEY_STORAGE); } catch { /* ignore */ }

      showToast(`Your last invoice was already created: ${data.invoice_no}`, 'success');
      await fetchAndShowReceipt(data.invoice_id, 'SALE RECEIPT');
      setCheckingPendingInvoice(false);
    } catch {
      // Network still down — don't guess, keep the key and let the user retry.
      setPendingCheckError(true);
      setCheckingPendingInvoice(false);
    }
  };

  useEffect(() => {
    resolvePendingInvoice();
  }, []);

  // Separately, recover a receipt that never got shown (invoice creation itself
  // already succeeded — this is a plain re-fetch, so it never blocks Submit).
  // Called on mount, and again whenever the browser regains connectivity (see the
  // 'online' listener below) — so recovery doesn't require a manual refresh.
  const recoverLastCreatedReceipt = async () => {
    let stored: { invoiceId: string; invoiceNo: string } | null = null;
    try {
      stored = JSON.parse(localStorage.getItem(WALKIN_LAST_CREATED_STORAGE) || 'null');
    } catch {
      stored = null;
    }
    if (!stored) return;

    const shown = await fetchAndShowReceipt(stored.invoiceId, 'SALE RECEIPT');
    if (shown) {
      try { localStorage.removeItem(WALKIN_LAST_CREATED_STORAGE); } catch { /* ignore */ }
      showToast(`Recovered receipt for invoice ${stored.invoiceNo}`, 'success');
    }
    // If it still fails (e.g. net is still down), leave it — the 'online' event,
    // next mount, or Duplicate Bill, can recover it. We don't retry-loop or block.
  };

  useEffect(() => {
    recoverLastCreatedReceipt();

    // The browser fires this the moment connectivity is restored — retry right
    // then instead of making the cashier remember to refresh the page.
    window.addEventListener('online', recoverLastCreatedReceipt);
    return () => window.removeEventListener('online', recoverLastCreatedReceipt);
  }, []);

  // Check if opening is done for today (from database)
  const checkOpeningStatus = async () => {
    try {
      const today = localToday();
      const response = await fetch(`/api/walkin-invoices/daily-cash/${today}`, {
        method: 'GET',
        credentials: 'include',
      });

      if (response.ok) {
        const data = await response.json();
        if (data.found && data.cash_opening > 0) {
          setIsOpeningDone(true);
          setOpeningData(data);
        } else {
          setIsOpeningDone(false);
          setOpeningData(null);
        }
      } else {
        setIsOpeningDone(false);
        setOpeningData(null);
      }
    } catch (error) {
      console.error('Error checking opening status:', error);
      setIsOpeningDone(false);
      setOpeningData(null);
    }
  };

  // Check if closing is done for today (from database)
  const checkClosingStatus = async () => {
    try {
      const today = localToday();
      const response = await fetch(`/api/walkin-invoices/daily-cash/${today}`, {
        method: 'GET',
        credentials: 'include',
      });

      if (response.ok) {
        const data = await response.json();
        if (data.found && data.total_closing !== null && data.total_closing !== undefined) {
          setIsClosingDone(true);
        } else {
          setIsClosingDone(false);
        }
      } else {
        setIsClosingDone(false);
      }
    } catch (error) {
      console.error('Error checking closing status:', error);
      setIsClosingDone(false);
    }
  };

  // Fetch default 100 products from stock API
  const fetchDefaultProducts = async () => {
    try {
      const params = new URLSearchParams();
      params.append('page', '1');
      params.append('limit', '100');
      params.append('batch_lines', 'true'); // each batch its own line (barcode / price / stock)

      const response = await fetch(`/api/stock/viewstock?${params.toString()}`, {
        method: 'GET',
        credentials: 'include',
      });

      if (response.ok) {
        const data = await response.json();
        // Filter only products with stock > 0
        const products = (data.data || data.products || []).filter((p: any) => (p.stock_level || p.stock || 0) > 0);
        setDefaultProducts(products);
      }
    } catch (error) {
      console.error('Error fetching default products:', error);
    }
  };

  // Fetch customers
  // keepSelection: after creating a customer, don't jump back to Walk-in.
  const fetchCustomers = async (keepSelection = false) => {
    try {
      const response = await fetch('/api/customers/viewcustomer?page=1&limit=1000', {
        method: 'GET',
        credentials: 'include',
      });

      if (response.ok) {
        const data = await response.json();
        const list: Customer[] = Array.isArray(data.data) ? data.data : [];
        // Walk-in customer(s) on top, the rest in the same order as before
        const customersList = [...list.filter(c => isWalkInName(c.cus_name)), ...list.filter(c => !isWalkInName(c.cus_name))];
        setCustomers(customersList);

        // Default = Walk-in Customer (exact "walk-in customer" name preferred)
        const walkInCustomer = customersList.find(c => c.cus_name.toLowerCase().replace(/[^a-z]/g, '') === 'walkincustomer')
          || customersList.find(c => isWalkInName(c.cus_name));
        if (walkInCustomer) {
          walkInIdRef.current = walkInCustomer.cus_id;
          if (!keepSelection) setSelectedCustomer(walkInCustomer.cus_id);
        }
      }
    } catch (error) {
      console.error('Error fetching customers:', error);
    }
  };

  // Fetch salesmans
  const fetchSalesmans = async () => {
    try {
      const response = await fetch('/api/admin/getcustomervendorbybranch', {
        method: 'GET',
        credentials: 'include',
      });

      if (response.ok) {
        const data = await response.json();
        const salesmansList = Array.isArray(data.salesmans) ? data.salesmans : [];
        setSalesmans(salesmansList);

        // Default salesman to Suleman if present
        const defaultSalesman = salesmansList.find(
          (s: Salesman) => s.sal_name?.toLowerCase() === 'suleman'
        );
        if (defaultSalesman) {
          setSelectedSalesman(defaultSalesman.sal_id);
        }
      }
    } catch (error) {
      console.error('Error fetching salesmans:', error);
    }
  };

  // Handle product selection
  const handleProductSelect = (product: Product) => {
    // Check if product has stock
    const stockQty = product.stock_level || product.stock || 0;
    if (stockQty <= 0) {
      showToast('This product is out of stock', 'error');
      return;
    }

    setSelectedProduct(product);
    setSelectedRowId(product.id || product.pro_id || null);
    setUnitPrice(product.price || 0);
    setQuantity(''); // Empty quantity field
    setPrice(0);
    setSearchTerm(product.product_name || ''); // Show selected product name in search field
    setSearchResults([]);
  };

  // Calculate price when quantity changes
  useEffect(() => {
    if (unitPrice && quantity) {
      setPrice(Number(unitPrice) * Number(quantity));
    }
  }, [unitPrice, quantity]);

  // Add item to selected items
  const addToCart = () => {
    // Validate: Check if product name is filled
    if (!selectedProduct && !searchTerm.trim()) {
      showToast('Please select a product from the list', 'error');
      return;
    }

    // Validate: Check if product exists in stock
    if (!selectedProduct) {
      showToast('Product not found in stock. Please select from suggestions.', 'error');
      return;
    }

    // Validate: Check if stock is available
    const stockQty = selectedProduct.stock_level || selectedProduct.stock || 0;
    if (stockQty <= 0) {
      showToast('This product is out of stock', 'error');
      return;
    }

    // Validate: Check quantity
    if (!quantity || Number(quantity) < 1) {
      showToast('Quantity must be at least 1', 'error');
      return;
    }

    // Same line already in the cart (same barcode, else same name): merge into that row.
    // Batches of one product share the name, so a barcode never merges by name.
    // The row keeps its unit price; this add's discount is added on top.
    const barcode = selectedProduct.barcode || selectedProduct.pro_barcode || '';
    const name = (selectedProduct.product_name || '').trim().toLowerCase();
    const existingIndex = selectedItems.findIndex(item =>
      barcode ? item.barcode === barcode : (name && item.product_name.trim().toLowerCase() === name)
    );
    const alreadyInCart = existingIndex >= 0 ? selectedItems[existingIndex].quantity : 0;

    // Validate: Check if quantity exceeds stock (counting what is already in the cart)
    if (Number(quantity) + alreadyInCart > stockQty) {
      showToast(`Cannot add more quantity. Available quantity: ${stockQty}`, 'error');
      return;
    }

    if (existingIndex >= 0) {
      const existing = selectedItems[existingIndex];
      const mergedQty = existing.quantity + Number(quantity);
      const mergedDiscount = existing.discount + discount * Number(quantity);
      const mergedPrice = existing.unit_price * mergedQty;
      const updated = [...selectedItems];
      updated[existingIndex] = {
        ...existing,
        quantity: mergedQty,
        price: mergedPrice,
        total: mergedPrice,
        discount: Math.min(mergedDiscount, mergedPrice),
        unit_discount: Math.min(mergedDiscount, mergedPrice) / mergedQty,
        stock: stockQty
      };
      setSelectedItems(updated);
      showToast(`${existing.product_name} already in cart - quantity updated to ${mergedQty}`, 'success');
    } else {
      const newItem: CartItem = {
        id: selectedProduct.id || selectedProduct.pro_id || '',
        product_batch_id: selectedProduct.product_batch_id,
        batch_label: selectedProduct.batch_label,
        product_name: selectedProduct.product_name || '',
        category: selectedProduct.category || '',
        unit_price: Number(unitPrice),
        quantity: Number(quantity),
        price: price, // price before discount (unit_price × quantity)
        discount: discount * Number(quantity), // discount per item × quantity = total discount
        total: price, // total before discount
        barcode: selectedProduct.barcode || selectedProduct.pro_barcode || '',
        stock: stockQty,
        unit_discount: Number(discount)
      };

      setSelectedItems([...selectedItems, newItem]);
    }

    // Reset form
    setSelectedProduct(null);
    setSelectedRowId(null);
    setUnitPrice('');
    setQuantity('');
    setPrice(0);
    setDiscount(0);
    setSearchTerm('');
    setSearchResults([]);
  };

  // Add a scanned product to the cart with quantity 1 (or +1 if already in the cart)
  const addScannedProduct = (product: Product) => {
    const stockQty = product.stock_level || product.stock || 0;
    const barcode = product.barcode || product.pro_barcode || '';
    const name = (product.product_name || '').trim().toLowerCase();
    const items = selectedItemsRef.current;
    const existingIndex = items.findIndex(item =>
      barcode ? item.barcode === barcode : (name && item.product_name.trim().toLowerCase() === name)
    );

    if (existingIndex >= 0) {
      const existing = items[existingIndex];
      const mergedQty = existing.quantity + 1;
      if (mergedQty > stockQty) {
        showToast(`Cannot add more quantity. Available quantity: ${stockQty}`, 'error');
      } else {
        const mergedPrice = existing.unit_price * mergedQty;
        const updated = [...items];
        updated[existingIndex] = {
          ...existing,
          quantity: mergedQty,
          price: mergedPrice,
          total: mergedPrice,
          discount: Math.min(existing.unit_discount * mergedQty, mergedPrice),
          stock: stockQty
        };
        selectedItemsRef.current = updated;
        setSelectedItems(updated);
        showToast(`${existing.product_name} already in cart - quantity updated to ${mergedQty}`, 'success');
      }
    } else {
      const unit = Number(product.price || 0);
      const updated = [...items, {
        id: product.id || product.pro_id || '',
        product_batch_id: product.product_batch_id,
        batch_label: product.batch_label,
        product_name: product.product_name || '',
        category: product.category || '',
        unit_price: unit,
        quantity: 1,
        price: unit,
        discount: 0,
        total: unit,
        barcode,
        stock: stockQty,
        unit_discount: 0
      }];
      selectedItemsRef.current = updated;
      setSelectedItems(updated);
      showToast(`${product.product_name} added to cart`, 'success');
    }

    // Reset form, ready for the next scan
    setSelectedProduct(null);
    setSelectedRowId(null);
    setUnitPrice('');
    setQuantity('');
    setPrice(0);
    setDiscount(0);
    setSearchTerm('');
    setSearchResults([]);
  };

  // Edit unit price / quantity / discount of a cart row; invalid input is ignored
  const updateCartItem = (index: number, field: 'unit_price' | 'quantity' | 'discount', raw: string) => {
    if (raw.trim() === '') return;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) return;

    const item = selectedItems[index];
    if (!item) return;
    let { unit_price, quantity, discount, unit_discount } = item;

    if (field === 'quantity') {
      if (!Number.isInteger(value) || value < 1) return;
      if (value > item.stock) {
        showToast(`Cannot add more quantity. Available quantity: ${item.stock}`, 'error');
        return;
      }
      quantity = value;
      discount = unit_discount * quantity;
    } else if (field === 'unit_price') {
      unit_price = value;
    } else {
      discount = value;
      unit_discount = value / quantity;
    }

    const price = unit_price * quantity;
    if (discount > price) {
      showToast('Discount cannot be more than the item total', 'error');
      return;
    }

    const updated = [...selectedItems];
    updated[index] = { ...item, unit_price, quantity, price, total: price, discount, unit_discount };
    setSelectedItems(updated);
  };

  // Remove from selected items
  const removeFromSelected = (index: number) => {
    const updated = [...selectedItems];
    updated.splice(index, 1);
    setSelectedItems(updated);
  };

  // Clear all items
  const clearAll = () => {
    setSelectedItems([]);
  };

  // Handle payment
  const handlePayment = async () => {
    if (selectedItems.length === 0) {
      showToast('Please add items to the invoice', 'error');
      return;
    }

    setShowPaymentModal(true);
  };

  // Submit payment
  const submitPayment = async () => {
    const paidAmount = finalAmount;
    if (paidAmount <= 0) {
      showToast('Please enter a valid payment amount', 'error');
      return;
    }

    if (!selectedCustomer) {
      showToast('Please select a customer', 'error');
      return;
    }

    if (submitting || checkingPendingInvoice) return;
    setSubmitting(true);

    // A fresh key per attempt — never inferred from cart content. Persisted in
    // localStorage (not just memory) so a page refresh mid-request can still be
    // resolved by resolvePendingInvoice() on next load instead of retrying blind.
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = crypto.randomUUID();
      try {
        localStorage.setItem(WALKIN_PENDING_KEY_STORAGE, idempotencyKeyRef.current);
      } catch {
        // localStorage unavailable (e.g. private mode) — in-memory retry still works this session
      }
    }

    try {
      const response = await fetch('/api/walkin-invoices', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          items: selectedItems.map(item => ({
            pro_name: item.product_name,
            product_batch_id: item.product_batch_id || null, // the batch whose stock is sold
            pro_quantity: item.quantity,
            unit_price: item.unit_price,
            discount: item.discount,
            cat_name: item.category,
            name: item.product_name  // Backend expects 'name' field
          })),
          customer_id: selectedCustomer,
          salesman_id: selectedSalesman || null,
          payment_method: paymentMethod.toLowerCase(),
          payment_date: paymentDate,
          manual_discount: manualDiscount,
          notes: '',
          idempotency_key: idempotencyKeyRef.current
        }),
      });

      if (response.ok) {
        const data = await response.json();

        // Invoice is confirmed created — the duplicate-creation risk is over, so
        // clear the pending key now, before even fetching the receipt.
        idempotencyKeyRef.current = null;
        try { localStorage.removeItem(WALKIN_PENDING_KEY_STORAGE); } catch { /* ignore */ }

        // Remember this invoice separately until its receipt is actually shown — if
        // the fetch below fails or a refresh interrupts it, the mount-time recovery
        // effect can find it and quietly re-fetch, without needing to guard against
        // duplicate creation (the invoice already, unambiguously, exists).
        try {
          localStorage.setItem(WALKIN_LAST_CREATED_STORAGE, JSON.stringify({
            invoiceId: data.invoice_id,
            invoiceNo: data.invoice_no
          }));
        } catch { /* ignore */ }

        // Immediate confirmation that the sale itself is safe, shown before we even
        // attempt to fetch the printable receipt — so a slow/failed receipt fetch
        // (see below) never leaves the cashier wondering whether the sale went through.
        Swal.fire({
          title: 'Invoice Created!',
          text: `Invoice ${data.invoice_no} has been recorded.`,
          icon: 'success',
          timer: 1500,
          showConfirmButton: false
        });

        // Online payment: upload its screenshots while the receipt loads. The bill is
        // already saved, so a failed upload only leaves the proof "missing".
        // The cashier comment is saved with the slips (or alone if no slip yet) and locks.
        const screenshots = proofFiles;
        const comment = isOnlineMethod(paymentMethod) ? proofComment.trim() : '';
        setProofFiles([]);
        setProofComment('');
        const proofUpload = data.proof_id && (screenshots.length > 0 || comment)
          ? (screenshots.length > 0
              ? uploadProofImages(data.proof_id, screenshots, undefined, comment || undefined)
              : saveCashierComment(data.proof_id, comment)
            ).then(() => '', (error: unknown) =>
              error instanceof Error ? error.message : 'Pay slip upload failed')
          : null;
        if (data.proof_id && screenshots.length === 0) {
          showToast(`Pay slip not attached for ${data.invoice_no} - attach it later from Payments Record.`, 'warning');
        }

        // Reset form
        clearAll();
        setShowPaymentModal(false);
        setAmountPaid('');
        setSelectedCustomer(walkInIdRef.current);
        const defaultSalesmanAfterSave = salesmans.find(
          (s) => s.sal_name?.toLowerCase() === 'suleman'
        );
        setSelectedSalesman(defaultSalesmanAfterSave ? defaultSalesmanAfterSave.sal_id : '');
        setPaymentDate(localToday());
        setManualDiscount(0);

        // Refresh products to update stock
        fetchDefaultProducts();

        // Fetch and show the receipt — a plain read, separate from the create step
        // above, so it's always safe to retry on its own if this part fails.
        const shown = await fetchAndShowReceipt(data.invoice_id, 'SALE RECEIPT');
        const uploadError = proofUpload ? await proofUpload : '';
        if (uploadError) {
          showToast(`Invoice ${data.invoice_no} saved, but the pay slip / comment did not save (${uploadError}). Add it later from Payments Record.`, 'error');
        }
        if (shown) {
          try { localStorage.removeItem(WALKIN_LAST_CREATED_STORAGE); } catch { /* ignore */ }
        } else {
          showToast(
            `Invoice ${data.invoice_no} was created, but the receipt could not be loaded. Check your internet connection and reopen it from Duplicate Bill.`,
            'error'
          );
        }
      } else {
        const errorData = await response.json();
        showToast(errorData.error || errorData.detail || 'Failed to create invoice', 'error');
      }
    } catch (error: any) {
      console.error('Error creating invoice:', error);
      const isNetworkError = error instanceof TypeError && /fetch/i.test(error.message || '');
      showToast(
        isNetworkError
          ? 'Internet connection problem. Please check your connection and try again.'
          : (error.message || 'Failed to create invoice'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Fetch today sales report
  const fetchTodaySales = async () => {
    try {
      const today = localToday();
      const response = await fetch(`/api/walkin-invoices/today?date=${today}`, {
        method: 'GET',
        credentials: 'include',
      });

      if (response.status === 401) {
        // Session expired, redirect to login
        showToast('Session expired. Please login again.', 'error');
        router.push('/login');
        return;
      }

      if (response.ok) {
        const data = await response.json();
        setTodaySalesReport(data);
        setShowTodaySalesModal(true);
      } else {
        showToast('Failed to fetch today sales', 'error');
      }
    } catch (error) {
      console.error('Error fetching today sales:', error);
      showToast('Failed to fetch today sales', 'error');
    }
  };

  // Handle Opening
  const handleOpening = () => {
    setShowOpeningModal(true);
  };

  // Submit Opening
  const submitOpening = async () => {
    const amount = Number(openingAmount);
    if (amount < 0) {
      showToast('Please enter a valid amount', 'error');
      return;
    }

    if (isSubmitting) return;
    setIsSubmitting(true);

    try {
      const today = localToday();
      const response = await fetch('/api/walkin-invoices/opening', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          date: today,
          amount: amount,
          notes: openingNote
        }),
      });

      if (response.ok) {
        setIsOpeningDone(true);
        Swal.fire({
          title: 'Opening Saved!',
          text: 'Opening balance has been recorded.',
          icon: 'success',
          timer: 2000,
          showConfirmButton: false
        });
        setShowOpeningModal(false);
        setOpeningAmount('');
        setOpeningNote('');
        checkOpeningStatus();
        checkClosingStatus();
      } else {
        const errorData = await response.json();
        showToast(errorData.detail || 'Failed to save opening', 'error');
      }
    } catch (error: any) {
      showToast(error.message || 'Failed to save opening', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Closing
  const handleClosing = async () => {
    try {
      const today = localToday();
      const response = await fetch(`/api/walkin-invoices/today?date=${today}`, {
        method: 'GET',
        credentials: 'include',
      });

      if (response.status === 401) {
        // Session expired, redirect to login
        showToast('Session expired. Please login again.', 'error');
        router.push('/login');
        return;
      }

      if (response.ok) {
        const data = await response.json();
        // Use total_sales (actual amount paid) from backend
        setTodayTotalSales(data.total_sales || 0);
        setShowClosingModal(true);
      } else {
        setTodayTotalSales(0);
        setShowClosingModal(true);
      }
    } catch (error) {
      console.error('Error fetching today sales:', error);
      setTodayTotalSales(0);
      setShowClosingModal(true);
    }
  };

  // Submit Closing
  const submitClosing = async () => {
    const amount = Number(closingAmount);
    if (amount < 0) {
      showToast('Please enter a valid amount', 'error');
      return;
    }

    if (isSubmitting) return;
    setIsSubmitting(true);

    try {
      const today = localToday();
      const response = await fetch('/api/walkin-invoices/closing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          date: today,
          amount: amount,
          notes: closingNote
        }),
      });

      if (response.ok) {
        const result = await response.json();

        let message = `Closing balance recorded.\nOpening: Rs. ${result.opening}\nTotal Sales: Rs. ${result.sales}\nExpected: Rs. ${result.expected}\nClosing: Rs. ${result.closing}`;
        if (result.difference !== 0) {
          message += `\nDifference: Rs. ${Math.abs(result.difference)} ${result.difference > 0 ? '(Extra)' : '(Short)'}`;
        } else {
          message += `\n✓ Balanced!`;
        }

        setIsClosingDone(true);
        Swal.fire({
          title: 'Closing Saved!',
          text: message,
          icon: 'success',
          timer: 5000,
          showConfirmButton: false
        });
        setShowClosingModal(false);
        setClosingAmount('');
        setClosingNote('');
        checkOpeningStatus();
        checkClosingStatus();
      } else if (response.status === 401) {
        showToast('Session expired. Please login again.', 'error');
        router.push('/login');
      } else {
        const errorData = await response.json();
        showToast(errorData.detail || 'Failed to save closing', 'error');
      }
    } catch (error: any) {
      showToast(error.message || 'Failed to save closing', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Fetch stock for view stock modal - use same API as product page
  const fetchStock = async () => {
    // Open modal first
    setShowStockModal(true);
    setHasSearched(false);
    setStockProducts([]);
    
    if (!stockSearchTerm.trim()) {
      return; // Don't fetch if no search term, user will search manually
    }
    
    try {
      setHasSearched(true);
      // Use same API as product page - /api/products with search_string
      const response = await fetch(`/api/products?page=1&limit=100&search_string=${encodeURIComponent(stockSearchTerm)}`, {
        method: 'GET',
        credentials: 'include',
      });

      if (response.ok) {
        const data = await response.json();
        // Show all products from search results, including zero stock
        setStockProducts(data.data || data.products || []);
      } else {
        setStockProducts([]);
        showToast('Failed to fetch stock', 'error');
      }
    } catch (error) {
      console.error('Error fetching stock:', error);
      showToast('Failed to fetch stock', 'error');
      setStockProducts([]);
    }
  };

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: printStyles }} />
      <div className="bg-white min-h-screen">
      {pendingCheckError && (
        <div className="bg-red-100 border-b-2 border-red-400 text-red-800 px-4 py-2 flex items-center justify-between gap-3 text-sm">
          <span>Couldn't verify your last transaction. Check your internet connection.</span>
          <button
            onClick={resolvePendingInvoice}
            className="regal-btn bg-red-600 text-white px-3 py-1 text-xs"
          >
            Retry
          </button>
        </div>
      )}
      {/* Navbar Header */}
      <nav className="flex items-center justify-between mb-4 md:mb-6 px-4 md:px-6 py-2 md:py-1 bg-regal-yellow shadow-lg relative">
        <div className="flex items-center">
          <div className="h-10 w-10 md:h-14 md:w-14 rounded-full bg-gradient-to-br from-regal-orange via-regal-yellow to-regal-orange p-0.5 shadow-lg transform hover:scale-105 transition-transform duration-300">
            <div className="h-full w-full rounded-full bg-white flex items-center justify-center overflow-hidden">
              <Image width={48} height={48} src="/european-logo.svg" alt="European Sports Logo" className="h-7 w-7 md:h-9 md:w-9 object-contain" />
            </div>
          </div>
          <span className='text-lg md:text-2xl font-semibold text-regal-black font-serif ml-2 hidden md:inline'>European <span className='font-bold'>Sports</span></span>
        </div>
        <div className="absolute left-1/2 transform -translate-x-1/2">
          <div className="text-lg md:text-2xl font-bold text-regal-black">INVOICES</div>
        </div>
        {/* Buttons - Hidden on mobile, visible on desktop */}
        <div className="hidden md:flex gap-2 md:gap-3 flex-wrap justify-end">
          <button
            onClick={() => setShowOpeningModal(true)}
            disabled={isOpeningDone || isSubmitting}
            className={`px-3 py-2 rounded-md text-xs md:text-sm font-semibold transition shadow-sm ${
              isOpeningDone
                ? 'bg-green-500 text-white cursor-not-allowed'
                : 'bg-regal-black text-regal-yellow hover:bg-gray-800'
            }`}
          >
            {isSubmitting ? 'Processing...' : isOpeningDone ? '✓ Opening Done' : 'Opening'}
          </button>
          <button
            onClick={handleClosing}
            disabled={isClosingDone || isSubmitting}
            className={`px-3 py-2 rounded-md text-xs md:text-sm font-semibold transition shadow-sm ${
              isClosingDone
                ? 'bg-green-500 text-white cursor-not-allowed'
                : 'bg-regal-black text-regal-yellow hover:bg-gray-800'
            }`}
          >
            {isSubmitting ? 'Processing...' : isClosingDone ? '✓ Closing Done' : 'Closing'}
          </button>
          <button
            onClick={() => fetchStock()}
            className="bg-regal-black text-regal-yellow px-3 py-2 rounded-md text-xs md:text-sm font-semibold hover:bg-gray-800 transition shadow-sm"
          >
            View Stock
          </button>
          <button
            onClick={() => fetchTodaySales()}
            className="bg-regal-black text-regal-yellow px-3 py-2 rounded-md text-xs md:text-sm font-semibold hover:bg-gray-800 transition shadow-sm"
          >
            Today Sales
          </button>
        </div>
      </nav>

      {/* Mobile Buttons - Visible only on mobile */}
      <div className="md:hidden flex gap-2 flex-wrap justify-center px-4 mb-4">
        <button
          onClick={() => setShowOpeningModal(true)}
          disabled={isOpeningDone || isSubmitting}
          className={`px-3 py-2 rounded-md text-xs font-semibold transition shadow-sm flex-1 ${
            isOpeningDone
              ? 'bg-green-500 text-white cursor-not-allowed'
              : 'bg-regal-black text-regal-yellow hover:bg-gray-800'
          }`}
        >
          {isSubmitting ? 'Processing...' : isOpeningDone ? '✓ Opening Done' : 'Opening'}
        </button>
        <button
          onClick={handleClosing}
          disabled={isClosingDone || isSubmitting}
          className={`px-3 py-2 rounded-md text-xs font-semibold transition shadow-sm flex-1 ${
            isClosingDone
              ? 'bg-green-500 text-white cursor-not-allowed'
              : 'bg-regal-black text-regal-yellow hover:bg-gray-800'
          }`}
        >
          {isSubmitting ? 'Processing...' : isClosingDone ? '✓ Closing Done' : 'Closing'}
        </button>
        <button
          onClick={() => fetchStock()}
          className="bg-regal-black text-regal-yellow px-3 py-2 rounded-md text-xs font-semibold hover:bg-gray-800 transition shadow-sm flex-1"
        >
          View Stock
        </button>
        <button
          onClick={() => fetchTodaySales()}
          className="bg-regal-black text-regal-yellow px-3 py-2 rounded-md text-xs font-semibold hover:bg-gray-800 transition shadow-sm flex-1"
        >
          Today Sales
        </button>
      </div>

      <div className="max-w-[98%] md:max-w-[95%] mx-auto px-2 md:px-4">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6">
          {/* Left Side - Product Selection Form (1 column) */}
          <div className="lg:col-span-1 space-y-3 md:space-y-4">
          <div className="regal-card p-3 md:p-6">
            <h2 className="text-lg md:text-xl font-semibold mb-3 md:mb-4">Add Product</h2>

            {/* Product Name / Search */}
            <div className="mb-3 md:mb-4">
              <label className="block text-sm font-medium mb-1">Product Name</label>
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setSelectedProduct(null);
                }}
                placeholder="Search product..."
                className="regal-input w-full h-9"
              />
              {scanStatusLine}
            </div>

            {/* Which barcode (batch) is being sold - several lines can share a name */}
            <div className="mb-3 md:mb-4">
              <label className="block text-sm font-medium mb-1">Barcode</label>
              <input
                type="text"
                value={selectedProduct ? `${selectedProduct.barcode || selectedProduct.pro_barcode || '-'}${selectedProduct.batch_label ? `  (${selectedProduct.batch_label})` : ''}` : ''}
                readOnly
                tabIndex={-1}
                placeholder="Select or scan a product"
                className="regal-input w-full h-9 font-mono text-xs bg-gray-50 cursor-not-allowed"
              />
            </div>

            {/* Unit Price */}
            <div className="mb-3 md:mb-4">
              <label className="block text-sm font-medium mb-1">Unit Price</label>
              <input
                type="number"
                value={unitPrice}
                onChange={(e) => setUnitPrice(Number(e.target.value))}
                className="regal-input w-full h-9"
                placeholder="Unit Price"
              />
            </div>

            {/* Quantity */}
            <div className="mb-3 md:mb-4">
              <label className="block text-sm font-medium mb-1">Quantity</label>
              <input
                type="number"
                min="1"
                step="1"
                value={quantity}
                // Empty while retyping (forcing 1 made backspace + "2" read 12); never below 1
                onChange={(e) => setQuantity(e.target.value === '' ? '' : Math.max(1, Math.floor(Number(e.target.value))))}
                className="regal-input w-full h-9"
                placeholder="Quantity"
              />
            </div>

            {/* Price */}
            <div className="mb-3 md:mb-4">
              <label className="block text-sm font-medium mb-1">Price</label>
              <input
                type="number"
                value={price}
                onChange={(e) => setPrice(Number(e.target.value))}
                className="regal-input w-full h-9"
                placeholder="Product Price"
                readOnly
              />
            </div>

            {/* Discount */}
            <div className="mb-3 md:mb-4">
              <label className="block text-sm font-medium mb-1">Discount</label>
              <input
                type="number"
                value={discount}
                onChange={(e) => setDiscount(Number(e.target.value))}
                className="regal-input w-full h-9"
                placeholder="Product Discount"
              />
            </div>

            {/* Add Button - Centered with reduced width */}
            <button
              onClick={addToCart}
              disabled={!selectedProduct}
              className="regal-btn bg-regal-yellow text-regal-black w-1/2 mx-auto block py-2 mb-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Add
            </button>

            {/* Payment Button */}
            <button
              onClick={handlePayment}
              disabled={selectedItems.length === 0}
              className="regal-btn bg-regal-yellow text-regal-black w-1/2 mx-auto block py-2 mb-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Payment
            </button>

            {/* Clear Button */}
            <button
              onClick={clearAll}
              className="regal-btn bg-gray-300 text-black w-1/2 mx-auto block py-2 mb-3"
            >
              Clear
            </button>

            {/* Totals Summary */}
            <div className="border-t pt-3 space-y-1">
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">Amount:</span>
                <span className="font-semibold">Rs. {totalAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">Quantities:</span>
                <span className="font-semibold">{selectedItems.reduce((sum, item) => sum + item.quantity, 0)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">Items:</span>
                <span className="font-semibold">{selectedItems.length}</span>
              </div>
            </div>
          </div>
          </div>

        {/* Right Side - Products List (Top) + Selected Items (Bottom) */}
        <div className="lg:col-span-2 space-y-4 md:space-y-6">
          {/* Products List (Top) - Shows search results or default products */}
          <div className="regal-card p-3 md:p-6" style={{ minHeight: '350px' }}>
            <h2 className="text-lg md:text-xl font-semibold mb-3 md:mb-4">
              Products ({searchResults.length > 0 ? searchResults.length : defaultProducts.filter(p => (p.stock_level || p.stock || 0) > 0).length})
            </h2>

            {/* Search Bar */}
            <div className="mb-3 md:mb-4">
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search products..."
                className="regal-input w-full h-10"
              />
              {scanStatusLine}
            </div>

            {/* Fixed height: the side scroll bar stays at the card's bottom, not under a short list */}
            <div className="overflow-x-auto overflow-y-auto" style={{ height: '280px' }}>
              <table className="w-full min-w-[600px]">
                <thead className="bg-gray-100 sticky top-0 z-10">
                  <tr>
                    <th className="px-4 py-4 text-left text-xs font-medium text-gray-500 uppercase">#</th>
                    <th className="px-4 py-4 text-left text-xs font-medium text-gray-500 uppercase">Product Name</th>
                    <th className="px-4 py-4 text-left text-xs font-medium text-gray-500 uppercase">Category</th>
                    <th className="px-4 py-4 text-left text-xs font-medium text-gray-500 uppercase">Price</th>
                    {!roleLoading && userRole !== 'cashier' && (
                      <th className="px-4 py-4 text-left text-xs font-medium text-gray-500 uppercase">Cost</th>
                    )}
                    <th className="px-4 py-4 text-left text-xs font-medium text-gray-500 uppercase">Stock</th>
                    <th className="px-4 py-4 text-left text-xs font-medium text-gray-500 uppercase">Barcode</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {(searchResults.length > 0 ? searchResults : defaultProducts.filter(p => (p.stock_level || p.stock || 0) > 0)).map((product, index) => (
                    <tr
                      key={product.id || product.pro_id || index}
                      onClick={() => handleProductSelect(product)}
                      className={`${
                        selectedRowId === (product.id || product.pro_id) ? 'bg-yellow-100 ring-2 ring-blue-500' : ''
                      } cursor-pointer bg-yellow-50`}
                    >
                      <td className="px-4 py-4 text-sm text-gray-900">{index + 1}</td>
                      <td className="px-4 py-4 text-sm font-medium text-gray-900">
                        {product.product_name}
                        {product.batch_label && <div className="text-[11px] font-normal text-gray-500">{product.batch_label}</div>}
                      </td>
                      <td className="px-4 py-4 text-sm text-gray-900">{product.category || '-'}</td>
                      <td className="px-4 py-4 text-sm font-semibold text-gray-900">{product.price || 0}</td>
                      {!roleLoading && userRole !== 'cashier' && (
                        <td className="px-4 py-4 text-sm font-semibold text-gray-900">{product.cost || 0}</td>
                      )}
                      <td className="px-4 py-4 text-sm text-gray-900">{product.stock_level || product.stock || 0}</td>
                      <td className="px-4 py-4 text-xs font-mono text-gray-700 whitespace-nowrap">{product.barcode || product.pro_barcode || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Selected Items (Bottom) */}
          <div className="regal-card p-3 md:p-6" style={{ minHeight: '330px' }}>
            <h2 className="text-lg md:text-xl font-semibold mb-3 md:mb-4">Selected Items ({selectedItems.length})</h2>
            {/* Fixed height: the side scroll bar stays at the card's bottom, not under a short table */}
            <div className="overflow-x-auto overflow-y-auto" style={{ height: '230px' }}>
              <table className="w-full min-w-[600px]">
                <thead className="bg-gray-100 sticky top-0">
                  <tr>
                    <th className="px-3 py-4 text-left text-xs font-medium text-gray-500 uppercase w-[22%]">Product</th>
                    <th className="px-3 py-4 text-left text-xs font-medium text-gray-500 uppercase w-[12%]">Unit Price</th>
                    <th className="px-3 py-4 text-center text-xs font-medium text-gray-500 uppercase">Quantity</th>
                    <th className="px-3 py-4 text-center text-xs font-medium text-gray-500 uppercase">Discount</th>
                    <th className="px-3 py-4 text-left text-xs font-medium text-gray-500 uppercase">Total</th>
                    <th className="px-3 py-4 text-left text-xs font-medium text-gray-500 uppercase">After Discount</th>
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
                      <td className="px-3 py-4 text-sm">
                        <EditableCell
                          value={item.unit_price}
                          onCommit={(raw) => updateCartItem(index, 'unit_price', raw)}
                          className="-ml-2"
                        />
                      </td>
                      <td className="px-3 py-4 text-sm text-center">
                        <EditableCell
                          value={item.quantity}
                          step="1"
                          onCommit={(raw) => updateCartItem(index, 'quantity', raw)}
                          className="text-center"
                        />
                      </td>
                      <td className="px-3 py-4 text-sm text-center text-red-700">
                        <EditableCell
                          value={item.discount}
                          onCommit={(raw) => updateCartItem(index, 'discount', raw)}
                          className="text-center"
                        />
                      </td>
                      <td className="px-3 py-4 text-sm">{item.price}</td>
                      <td className="px-3 py-4 text-sm font-semibold text-green-700 text-center">{item.price - item.discount}</td>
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
                      <td colSpan={8} className="px-3 py-8 text-center text-gray-500">
                        No selected items
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-3 md:p-4">
          <div className="bg-white rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto p-3 md:p-6">
            <div className="flex justify-between items-center mb-3 md:mb-4">
              <h2 className="text-lg md:text-xl font-bold">Payment</h2>
              <button
                onClick={() => setShowPaymentModal(false)}
                className="text-gray-500 hover:text-gray-700 text-2xl"
              >
                ×
              </button>
            </div>

            {/* Customer and Salesman */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 mb-3 md:mb-4">
              <div>
                <label className="block text-sm font-medium mb-1">Select Customer</label>
                <CustomerPicker
                  value={selectedCustomer}
                  customers={customers}
                  onChange={setSelectedCustomer}
                  onCreate={(typed) => {
                    setNewCustomerName(typed);
                    setShowAddCustomerModal(true);
                  }}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Select Salesman</label>
                <select
                  value={selectedSalesman}
                  onChange={(e) => setSelectedSalesman(e.target.value)}
                  className="regal-input w-full"
                >
                  <option value="">Select Salesman</option>
                  {salesmans.map((salesman) => (
                    <option key={salesman.sal_id} value={salesman.sal_id}>
                      {salesman.sal_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Payment Method and Total Amount */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 mb-3 md:mb-4">
              <div>
                <label className="block text-sm font-medium mb-1">Payment Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="regal-input w-full"
                >
                  <option value="Cash">Cash</option>
                  <option value="Easypaisa Zohaib">Easypaisa Zohaib</option>
                  <option value="Easypaisa Yasir">Easypaisa Yasir</option>
                  <option value="Faysal Bank">Faysal Bank</option>
                </select>
                {/* Screenshot of an online payment (optional - can be added later) */}
                {isOnlineMethod(paymentMethod) && (
                  <div className="mt-3">
                    <ProofImagePicker
                      files={proofFiles}
                      onChange={setProofFiles}
                      onError={(message) => showToast(message, 'error')}
                      disabled={submitting}
                    />
                  </div>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Total Amount</label>
                <input
                  type="number"
                  value={totalAmount}
                  onChange={(e) => {}}
                  className="regal-input w-full bg-gray-100"
                  readOnly
                />
                {/* Cashier comment: next to the pay slip (right column), saved with it and locked */}
                {isOnlineMethod(paymentMethod) && (
                  <div className="mt-3">
                    <label className="block text-sm font-medium mb-1">
                      Comment <span className="text-gray-500 font-normal">(optional)</span>
                    </label>
                    <textarea
                      value={proofComment}
                      onChange={(e) => setProofComment(e.target.value)}
                      className="regal-input w-full h-16 resize-none !px-2 !py-1.5 leading-snug"
                      maxLength={500}
                      placeholder="Write your comment"
                      disabled={submitting}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Total Discount and After Discount */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 mb-3 md:mb-4">
              <div>
                <label className="block text-sm font-medium mb-1">
                  Total Discount
                  {itemDiscount > 0 && (
                    <span className="text-xs text-gray-500 ml-2">
                      (Item: Rs. {itemDiscount})
                    </span>
                  )}
                </label>
                <input
                  type="number"
                  value={manualDiscount}
                  onChange={(e) => setManualDiscount(Number(e.target.value))}
                  className="regal-input w-full"
                  placeholder="Enter discount"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">After Discount</label>
                <input
                  type="number"
                  value={finalAmount}
                  onChange={(e) => {}}
                  className="regal-input w-full bg-gray-100"
                  readOnly
                />
              </div>
            </div>

            {/* Amount Paid and Date */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 mb-3 md:mb-6">
              <div>
                <label className="block text-sm font-medium mb-1">Amount Paid</label>
                <input
                  type="number"
                  value={finalAmount}
                  onChange={(e) => {}}
                  className="regal-input w-full bg-gray-100"
                  readOnly
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Date</label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="regal-input w-full"
                />
              </div>
            </div>

            <div className="flex gap-2">
              <button
                onClick={submitPayment}
                disabled={submitting || checkingPendingInvoice}
                className="regal-btn bg-regal-yellow text-regal-black flex-1 disabled:opacity-50"
              >
                {submitting
                  ? 'Processing...'
                  : checkingPendingInvoice
                  ? 'Checking previous transaction...'
                  : 'Confirm Payment'}
              </button>
              <button
                onClick={() => setShowPaymentModal(false)}
                className="regal-btn bg-gray-300 text-black flex-1"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Customer Modal - same pop-up as Customer Invoice / Quotation */}
      <AddCustomerModal
        open={showAddCustomerModal}
        initialName={newCustomerName}
        onClose={() => {
          setShowAddCustomerModal(false);
          setNewCustomerName('');
        }}
        onAdded={async (customerId) => {
          await fetchCustomers(true);
          setSelectedCustomer(customerId);
        }}
      />

      {/* Stock View Modal */}
      {showStockModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-3 md:p-4">
          <div className="bg-white rounded-lg overflow-hidden flex flex-col shadow-2xl max-h-[90vh] w-full max-w-4xl">
            {/* Header */}
            <div className="flex justify-between items-center px-4 md:px-6 py-3 md:py-4 border-b border-gray-200 bg-gray-50 flex-shrink-0">
              <h2 className="text-lg md:text-2xl font-bold text-gray-800">Stock Inventory</h2>
              <button
                onClick={() => setShowStockModal(false)}
                className="text-gray-500 hover:text-gray-700 text-3xl font-light transition"
              >
                ×
              </button>
            </div>

            {/* Search Bar */}
            <div className="px-6 py-4 border-b border-gray-200 bg-white flex-shrink-0">
              <div className="flex items-center gap-3">
                <svg className="w-5 h-5 text-gray-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <input
                  type="text"
                  value={stockSearchTerm}
                  onChange={(e) => setStockSearchTerm(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && fetchStock()}
                  placeholder="Search by product name or barcode..."
                  className="regal-input w-full text-sm py-2"
                  autoFocus
                />
                <button
                  onClick={fetchStock}
                  className="bg-regal-black text-regal-yellow px-6 py-2 rounded-md text-sm font-semibold hover:bg-gray-800 transition shadow-sm whitespace-nowrap flex-shrink-0"
                >
                  Search
                </button>
              </div>
            </div>

            {/* Table */}
            <div className="flex-1 overflow-auto bg-gray-50">
              <table className="table-fixed w-full">
                <thead className="bg-gray-100 sticky top-0 z-10">
                  <tr className="text-gray-700 font-semibold text-xs uppercase tracking-wider">
                    <th className="px-6 py-4 text-left border-b border-gray-300">Product Name</th>
                    <th className="px-6 py-4 text-left border-b border-gray-300">Stock</th>
                    <th className="px-6 py-4 text-left border-b border-gray-300">Branch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {!hasSearched ? (
                    <tr>
                      <td colSpan={3} className="px-6 py-32 text-center">
                        <div className="flex flex-col items-center justify-center">
                          <svg className="w-24 h-24 mx-auto mb-6 text-gray-300 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                          </svg>
                          <p className="text-gray-500 text-lg font-medium">Enter a product name or barcode to search</p>
                          <p className="text-gray-400 text-sm mt-2">Results will appear here</p>
                        </div>
                      </td>
                    </tr>
                  ) : stockProducts.length > 0 ? (
                    stockProducts.map((product, index) => (
                      <tr 
                        key={product.pro_id || index} 
                        className="hover:bg-blue-50 transition text-sm"
                      >
                        <td className="px-6 py-4 text-gray-900 font-medium truncate" title={product.pro_name}>
                          {product.pro_name || 'N/A'}
                        </td>
                        <td className="px-6 py-4">
                          <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold ${
                            (product.stock || 0) > 0 
                              ? 'bg-green-100 text-green-800' 
                              : 'bg-red-100 text-red-800'
                          }`}>
                            {product.stock || 0}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-gray-700 truncate" title={product.branch}>
                          {product.branch || 'N/A'}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={3} className="px-6 py-32 text-center">
                        <div className="flex flex-col items-center justify-center">
                          <svg className="w-24 h-24 mx-auto mb-6 text-gray-300 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          <p className="text-gray-500 text-lg font-medium">No products found</p>
                          <p className="text-gray-400 text-sm mt-2">Try searching with a different term</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer */}
            {hasSearched && stockProducts.length > 0 && (
              <div className="px-6 py-3 border-t border-gray-200 bg-gray-50 text-sm text-gray-600 flex-shrink-0">
                Total Products: <span className="font-semibold text-gray-900">{stockProducts.length}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Opening Modal */}
      {showOpeningModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-3 md:p-4">
          <div className="bg-white rounded-lg max-w-md w-full p-3 md:p-6">
            <div className="flex justify-between items-center mb-3 md:mb-4">
              <h2 className="text-lg md:text-xl font-bold">Opening Balance</h2>
              <button
                onClick={() => setShowOpeningModal(false)}
                className="text-gray-500 hover:text-gray-700 text-2xl"
              >
                ×
              </button>
            </div>

            <div className="mb-3 md:mb-4">
              <label className="block text-sm font-medium mb-1">Date</label>
              <input
                type="date"
                value={localToday()}
                className="regal-input w-full bg-gray-100"
                readOnly
              />
            </div>

            <div className="mb-3 md:mb-4">
              <label className="block text-sm font-medium mb-1">Amount *</label>
              <input
                type="number"
                value={openingAmount}
                onChange={(e) => setOpeningAmount(e.target.value)}
                className="regal-input w-full"
                placeholder="Enter amount"
                autoFocus
              />
            </div>

            <div className="mb-6">
              <label className="block text-sm font-medium mb-1">Notes (Optional)</label>
              <textarea
                value={openingNote}
                onChange={(e) => setOpeningNote(e.target.value)}
                className="regal-input w-full"
                placeholder="Any notes..."
                rows={2}
              />
            </div>

            <div className="flex gap-2">
              <button
                onClick={submitOpening}
                disabled={isSubmitting}
                className="regal-btn bg-regal-yellow text-regal-black flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? 'Saving...' : 'Save Opening'}
              </button>
              <button
                onClick={() => setShowOpeningModal(false)}
                disabled={isSubmitting}
                className="regal-btn bg-gray-300 text-black flex-1 disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Closing Modal */}
      {showClosingModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg max-w-md w-full p-6">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-bold">Closing Balance</h2>
              <button
                onClick={() => setShowClosingModal(false)}
                className="text-gray-500 hover:text-gray-700 text-2xl"
              >
                ×
              </button>
            </div>

            <div className="mb-4">
              <label className="block text-sm font-medium mb-1">Date</label>
              <input
                type="date"
                value={localToday()}
                className="regal-input w-full bg-gray-100"
                readOnly
              />
            </div>

            <div className="mb-4 p-3 bg-blue-50 rounded border border-blue-200 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">Total Sales:</span>
                <span className="font-semibold">Rs. {(todayTotalSales || 0).toFixed(2)}</span>
              </div>
              {openingData && (
                <div className="flex justify-between text-sm border-t pt-2">
                  <span className="text-gray-600">Opening:</span>
                  <span className="font-semibold">Rs. {(openingData.cash_opening || 0).toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold border-t pt-2">
                <span className="text-gray-800">Expected:</span>
                <span className="font-bold text-regal-black">Rs. {((todayTotalSales || 0) + (openingData?.cash_opening || 0)).toFixed(2)}</span>
              </div>
            </div>

            <div className="mb-4">
              <label className="block text-sm font-medium mb-1">Total Closing Amount *</label>
              <input
                type="number"
                value={closingAmount}
                onChange={(e) => setClosingAmount(e.target.value)}
                className="regal-input w-full"
                placeholder="Enter total closing amount (all payment methods)"
                autoFocus
              />
            </div>

            <div className="mb-6">
              <label className="block text-sm font-medium mb-1">Notes (Optional)</label>
              <textarea
                value={closingNote}
                onChange={(e) => setClosingNote(e.target.value)}
                className="regal-input w-full"
                placeholder="Any notes..."
                rows={2}
              />
            </div>

            <div className="flex gap-2">
              <button
                onClick={submitClosing}
                disabled={isSubmitting}
                className="regal-btn bg-regal-yellow text-regal-black flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? 'Saving...' : 'Save Closing'}
              </button>
              <button
                onClick={() => setShowClosingModal(false)}
                disabled={isSubmitting}
                className="regal-btn bg-gray-300 text-black flex-1 disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Today Sales Report Modal */}
      {showTodaySalesModal && todaySalesReport && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4 print-modal-container">
          <div className="bg-white rounded-lg max-w-4xl w-full max-h-[90vh] overflow-y-auto">
            {/* Print Button */}
            <div className="sticky top-0 bg-white border-b px-6 py-4 flex justify-between items-center z-10">
              <h2 className="text-2xl font-bold text-gray-800">Today's Sales Report</h2>
              <div className="flex gap-2">
                <button
                  onClick={() => window.print()}
                  className="bg-regal-black text-regal-yellow px-4 py-2 rounded-md text-sm font-semibold hover:bg-gray-800 transition flex items-center gap-2"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                  </svg>
                  Print Report
                </button>
                <button
                  onClick={() => setShowTodaySalesModal(false)}
                  className="text-gray-500 hover:text-gray-700 text-2xl"
                >
                  ×
                </button>
              </div>
            </div>

            {/* Report Content - Printable */}
            <div id="printable-report" className="p-6">
              {/* Header */}
              <div className="text-center mb-6 pb-4 border-b-2 border-gray-300 print:border-b-0">
                <h1 className="text-3xl font-bold text-gray-900 mb-2">European Sporstwear</h1>
                <h2 className="text-xl font-semibold text-gray-700">Daily Sales Report</h2>
                <p className="text-gray-600 mt-1">
                  {todaySalesReport.date ? new Date(todaySalesReport.date + 'T00:00:00').toLocaleDateString('en-PK', { 
                    weekday: 'long', 
                    year: 'numeric', 
                    month: 'long', 
                    day: 'numeric' 
                  }) : new Date().toLocaleDateString('en-PK', { 
                    weekday: 'long', 
                    year: 'numeric', 
                    month: 'long', 
                    day: 'numeric' 
                  })}
                </p>
              </div>

              {/* Summary Cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                {/* Opening Balance */}
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <svg className="w-6 h-6 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span className="text-sm font-medium text-blue-800">Opening Balance</span>
                  </div>
                  <p className="text-2xl font-bold text-blue-900">Rs. {(todaySalesReport.opening || 0).toFixed(2)}</p>
                </div>

                {/* Total Sales */}
                <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <svg className="w-6 h-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                    </svg>
                    <span className="text-sm font-medium text-green-800">Total Sales</span>
                  </div>
                  <p className="text-2xl font-bold text-green-900">Rs. {(todaySalesReport.total_sales || 0).toFixed(2)}</p>
                </div>

                {/* Total Expenses */}
                <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <svg className="w-6 h-6 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 17h8m0 0V9m0 8l-8-8-4 4-6-6" />
                    </svg>
                    <span className="text-sm font-medium text-red-800">Total Expenses</span>
                  </div>
                  <p className="text-2xl font-bold text-red-900">Rs. {(todaySalesReport.total_expenses || 0).toFixed(2)}</p>
                </div>

                {/* Cash In Hand */}
                <div className="bg-purple-50 border border-purple-200 rounded-lg p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <svg className="w-6 h-6 text-purple-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
                    </svg>
                    <span className="text-sm font-medium text-purple-800">Cash In Hand</span>
                  </div>
                  <p className="text-2xl font-bold text-purple-900">Rs. {(todaySalesReport.cash_in_hand || 0).toFixed(2)}</p>
                </div>
              </div>

              {/* Payment Method Breakdown */}
              <div className="mb-6">
                <h3 className="text-lg font-semibold text-gray-800 mb-3">Payment Method Breakdown</h3>
                <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                  <table className="w-full">
                    <thead className="bg-gray-100">
                      <tr>
                        <th className="px-4 py-3 text-left text-sm font-semibold text-gray-700">Payment Method</th>
                        <th className="px-4 py-3 text-right text-sm font-semibold text-gray-700">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      <tr className="hover:bg-gray-50">
                        <td className="px-4 py-3 text-sm text-gray-900">Cash</td>
                        <td className="px-4 py-3 text-right text-sm font-medium text-green-700">
                          Rs. {(todaySalesReport.cash_sales || 0).toFixed(2)}
                        </td>
                      </tr>
                      <tr className="hover:bg-gray-50">
                        <td className="px-4 py-3 text-sm text-gray-900">EasyPaisa Zohaib</td>
                        <td className="px-4 py-3 text-right text-sm font-medium text-blue-700">
                          Rs. {(todaySalesReport.easypaisa_zohaib_sales || 0).toFixed(2)}
                        </td>
                      </tr>
                      <tr className="hover:bg-gray-50">
                        <td className="px-4 py-3 text-sm text-gray-900">EasyPaisa Yasir</td>
                        <td className="px-4 py-3 text-right text-sm font-medium text-blue-700">
                          Rs. {(todaySalesReport.easypaisa_yasir_sales || 0).toFixed(2)}
                        </td>
                      </tr>
                      <tr className="hover:bg-gray-50">
                        <td className="px-4 py-3 text-sm text-gray-900">Faysal Bank</td>
                        <td className="px-4 py-3 text-right text-sm font-medium text-blue-700">
                          Rs. {(todaySalesReport.bank_sales || 0).toFixed(2)}
                        </td>
                      </tr>
                      <tr className="bg-gray-50 font-semibold">
                        <td className="px-4 py-3 text-sm text-gray-900">Total Sales</td>
                        <td className="px-4 py-3 text-right text-sm text-green-700">
                          Rs. {(todaySalesReport.total_sales || 0).toFixed(2)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Calculation Summary */}
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
                <h3 className="text-lg font-semibold text-gray-800 mb-3">Calculation Summary</h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-600">Opening Balance:</span>
                    <span className="font-medium text-gray-900">Rs. {(todaySalesReport.opening || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Add: Cash Sales:</span>
                    <span className="font-medium text-green-700">+ Rs. {(todaySalesReport.cash_sales || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between border-t pt-2">
                    <span className="text-gray-600">Subtotal:</span>
                    <span className="font-medium text-gray-900">Rs. {((todaySalesReport.opening || 0) + (todaySalesReport.cash_sales || 0)).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Less: Expenses:</span>
                    <span className="font-medium text-red-700">- Rs. {(todaySalesReport.total_expenses || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between border-t-2 border-gray-300 pt-2 text-lg font-bold">
                    <span className="text-gray-900">Cash In Hand:</span>
                    <span className="text-purple-700">Rs. {(todaySalesReport.cash_in_hand || 0).toFixed(2)}</span>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="mt-6 pt-4 border-t border-gray-300 text-center text-sm text-gray-600 print:block hidden">
                <p>This is a computer-generated report.</p>
                <p className="mt-1">Generated on {new Date().toLocaleString('en-PK')}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PDF View Modal */}
      {loadingReceipt && (
        <div className="fixed inset-0 bg-black bg-opacity-30 backdrop-blur-sm flex items-center justify-center z-[100]">
          <div className="bg-white rounded-lg px-8 py-6 shadow-xl flex flex-col items-center gap-3">
            <svg className="animate-spin h-8 w-8 text-regal-orange" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
            </svg>
            <span className="text-regal-black font-medium">Loading receipt...</span>
          </div>
        </div>
      )}

      {showPdfModal && pdfUrl && (
        <div
          className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 backdrop-blur-sm"
          onClick={() => setShowPdfModal(false)}
        >
          <div
            className="bg-white rounded-lg p-6 max-w-4xl w-full max-h-[95vh] overflow-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-semibold">{billType}</h2>
              <button
                onClick={() => setShowPdfModal(false)}
                className="text-gray-500 hover:text-gray-700 p-2"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <iframe
              src={pdfUrl}
              className="w-full h-[80vh] border-2 border-gray-300 rounded-lg"
              title={billType}
            />
          </div>
        </div>
      )}
    </div>
    </div>
    </>
  );
};


export default WalkInInvoicePage;
