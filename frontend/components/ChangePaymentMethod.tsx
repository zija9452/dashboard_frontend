'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Swal from 'sweetalert2';
import ProofImagePicker from '@/components/ProofImagePicker';
import { useToast } from '@/components/ui/Toast';
import {
  PAYMENT_METHODS, PAYMENT_PROOFS_CHANGED, PaymentProof, WALKIN_PAYMENT_METHODS, isOnlineMethod, saveCashierComment,
  uploadProofImages,
} from '@/lib/paymentMethods';

const formatAmount = (value: number) => value.toLocaleString('en-PK', { maximumFractionDigits: 2 });
const formatDate = (value: string | null) => (value ? new Date(value).toLocaleDateString('en-GB') : '-');

interface BillPayment {
  payment_index: number;
  payment_id: string | null; // null: old payment saved without an id
  amount: number;
  payment_method: string;
  date: string | null;
  status: string | null;
  has_slip: boolean;
  blocked: string | null; // why it cannot be changed
}

interface Bill {
  type: string; // WALKIN / CUSTOMIZED
  invoice_no: string;
  customer_name: string | null;
  payments: BillPayment[];
}

interface ChangePaymentMethodModalProps {
  invoiceNo?: string; // opened from a payment: its bill loads at once, no search box
  paymentId?: string;
  onClose: () => void;
  onChanged: (proof: PaymentProof | null) => void; // null = not an online payment now
}

/**
 * Popup (Admin / Sales): move a payment to another method when the wrong one was
 * picked on the invoice. Mount it to open it. Cash to online takes the pay slip and
 * comment like the invoice does (optional, can be attached later).
 */
const ChangePaymentMethodModal: React.FC<ChangePaymentMethodModalProps> = ({ invoiceNo, paymentId, onClose, onChanged }) => {
  const { showToast } = useToast();
  // showToast is a new function after every toast; through a ref it does not reload
  // the bill (which would clear the picked method and pay slip)
  const toastRef = useRef(showToast);
  useEffect(() => { toastRef.current = showToast; }, [showToast]);
  const [search, setSearch] = useState('');
  const [bill, setBill] = useState<Bill | null>(null);
  const [loading, setLoading] = useState(!!invoiceNo);
  const [paymentIndex, setPaymentIndex] = useState(0);
  const [method, setMethod] = useState('');
  const [proofFiles, setProofFiles] = useState<File[]>([]);
  const [proofComment, setProofComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const payment = bill?.payments.find((p) => p.payment_index === paymentIndex) || null;
  const methods = bill?.type === 'WALKIN' ? WALKIN_PAYMENT_METHODS : PAYMENT_METHODS;
  // The bill's own method is selected first; Change opens when another one is picked
  const currentMethod = payment
    ? methods.find((m) => m.toLowerCase() === payment.payment_method) || payment.payment_method
    : '';
  const changed = !!payment && method !== currentMethod;
  const online = changed && isOnlineMethod(method);
  // With a slip already attached it stays; without one it can be attached here
  const canAttach = online && !payment?.has_slip;

  const selectPayment = useCallback((found: Bill, index: number) => {
    const picked = found.payments.find((p) => p.payment_index === index);
    const list = found.type === 'WALKIN' ? WALKIN_PAYMENT_METHODS : PAYMENT_METHODS;
    setPaymentIndex(index);
    setMethod(picked ? list.find((m) => m.toLowerCase() === picked.payment_method) || picked.payment_method : '');
    setProofFiles([]);
    setProofComment('');
  }, []);

  const loadBill = useCallback(async (number: string) => {
    try {
      setLoading(true);
      const response = await fetch(`/api/payment-proofs/change-method?invoice_no=${encodeURIComponent(number)}`, {
        credentials: 'include',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Bill not found');
      const found = data as Bill;
      setBill(found);
      const first = (paymentId && found.payments.find((p) => p.payment_id === paymentId)) || found.payments[0];
      selectPayment(found, first?.payment_index ?? 0);
    } catch (err) {
      setBill(null);
      toastRef.current(err instanceof Error ? err.message : 'Bill not found', 'error');
    } finally {
      setLoading(false);
    }
  }, [paymentId, selectPayment]);

  useEffect(() => {
    if (invoiceNo) loadBill(invoiceNo);
  }, [invoiceNo, loadBill]);

  const handleFind = (e: React.FormEvent) => {
    e.preventDefault();
    if (search.trim() && !loading) loadBill(search.trim());
  };

  const handleChange = async () => {
    if (!bill || !payment || !changed || submitting) return;
    const result = await Swal.fire({
      title: 'Change payment method?',
      text: `${bill.invoice_no}, Rs. ${formatAmount(payment.amount)}: ${currentMethod} to ${method}.`
        + (!online && payment.has_slip ? ' The attached pay slip will be deleted.' : ''),
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#3085d6',
      confirmButtonText: 'Yes, change it!',
      cancelButtonText: 'No, cancel',
    });
    if (!result.isConfirmed) return;

    setSubmitting(true);
    try {
      const response = await fetch('/api/payment-proofs/change-method', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoice_no: bill.invoice_no,
          payment_id: payment.payment_id,
          payment_index: payment.payment_index,
          old_method: payment.payment_method,
          new_method: method.toLowerCase(),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Payment method could not be changed');

      // The method is already changed, so a failed upload only leaves the pay slip
      // "not attached" (same as the invoice pages)
      let proof: PaymentProof | null = data.proof || null;
      let uploadError = '';
      const comment = canAttach ? proofComment.trim() : '';
      if (proof && canAttach && (proofFiles.length > 0 || comment)) {
        try {
          proof = proofFiles.length > 0
            ? await uploadProofImages(proof.id, proofFiles, undefined, comment || undefined)
            : await saveCashierComment(proof.id, comment);
        } catch (err) {
          uploadError = err instanceof Error ? err.message : 'Pay slip upload failed';
        }
      }
      try { window.dispatchEvent(new Event(PAYMENT_PROOFS_CHANGED)); } catch { /* ignore */ }

      if (uploadError) {
        Swal.fire({
          title: 'Payment Method Changed',
          text: `The method is changed, but the pay slip / comment was not saved (${uploadError}). Add it later from Payments Record.`,
          icon: 'warning',
        });
      } else {
        Swal.fire({
          title: 'Payment Method Changed!',
          text: proof?.status === 'MISSING'
            ? `${bill.invoice_no} is now ${method}. Pay slip not attached - attach it later from Payments Record.`
            : `${bill.invoice_no} is now ${method}.`,
          icon: 'success',
          timer: 2500,
          timerProgressBar: true,
          showConfirmButton: false,
        });
      }
      onChanged(proof);
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Payment method could not be changed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg p-4 md:p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <h3 className="text-lg md:text-xl font-semibold mb-3 md:mb-4">Change Payment Method</h3>

        {!invoiceNo && (
          <form onSubmit={handleFind} className="flex items-end gap-2 mb-4">
            <div className="flex-1">
              <label className="block text-sm font-medium mb-1">Bill No</label>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                autoFocus
                placeholder="Full bill number, like SIN-1767"
                className="regal-input w-full"
                disabled={submitting}
              />
            </div>
            <button
              type="submit"
              disabled={loading || submitting || !search.trim()}
              className="regal-btn bg-regal-yellow text-regal-black whitespace-nowrap disabled:opacity-50"
            >
              Find
            </button>
          </form>
        )}

        {loading && <p className="text-sm text-gray-500">Loading...</p>}

        {!loading && bill && !payment && <p className="text-sm text-gray-500">{bill.invoice_no} has no payments.</p>}

        {!loading && bill && payment && (
          <div className="space-y-4">
            {([
              ['Invoice No', bill.invoice_no],
              ['Customer', bill.customer_name || '-'],
              ['Payment Date', formatDate(payment.date)],
              ['Amount', `Rs. ${formatAmount(payment.amount)}`],
              ['Payment Method', currentMethod],
            ] as [string, string][]).map(([label, value]) => (
              <div key={label} className="flex justify-between border-b border-gray-100 pb-3">
                <span className="text-sm text-gray-500">{label}</span>
                <span className="text-sm font-medium text-gray-900 text-right ml-4">{value}</span>
              </div>
            ))}

            {/* A customized bill can have several payments; each one changes on its own */}
            {!paymentId && bill.payments.length > 1 && (
              <div>
                <label className="block text-sm font-medium mb-1">Payment</label>
                <select
                  value={paymentIndex}
                  onChange={(e) => selectPayment(bill, Number(e.target.value))}
                  className="regal-input w-full capitalize"
                  disabled={submitting}
                >
                  {bill.payments.map((p) => (
                    <option key={p.payment_index} value={p.payment_index}>
                      {`${formatDate(p.date)} - Rs. ${formatAmount(p.amount)} - ${p.payment_method}`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium mb-1">Payment Method</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="regal-input w-full"
                disabled={submitting || !!payment.blocked}
              >
                {!methods.includes(currentMethod) && <option value={currentMethod}>{currentMethod}</option>}
                {methods.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              {payment.blocked && <p className="text-sm text-red-600 mt-1">{payment.blocked}</p>}
              {online && payment.has_slip && (
                <p className="text-xs text-gray-500 mt-1">The attached pay slip stays and has to be approved for {method}.</p>
              )}
            </div>

            {/* Same pay slip + comment as on the invoice, both optional */}
            {canAttach && (
              <>
                <ProofImagePicker
                  files={proofFiles}
                  onChange={setProofFiles}
                  onError={(message) => showToast(message, 'error')}
                  disabled={submitting}
                />
                <div>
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
              </>
            )}
          </div>
        )}

        <div className="flex gap-2 mt-6">
          <button
            type="button"
            onClick={handleChange}
            disabled={loading || submitting || !changed || !!payment?.blocked}
            className="regal-btn bg-regal-yellow text-regal-black flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? 'Please wait...' : 'Change'}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="regal-btn bg-gray-300 text-black flex-1 disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};

export default ChangePaymentMethodModal;
