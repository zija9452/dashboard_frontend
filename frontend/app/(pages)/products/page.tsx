'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useToast } from '@/components/ui/Toast';
import Swal from 'sweetalert2';
import { useRouter } from 'next/navigation';
import Pagination from '@/components/ui/Pagination';
import { productsApi, Product } from '@/lib/api/products';
import PageHeader from '@/components/ui/PageHeader';
import ImageZoomViewer from '@/components/ui/ImageZoomViewer';
import { useBranch } from '@/lib/branch';
import SearchBox from '@/components/ui/SearchBox';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { useBatchLines, shopLinesUrl, ShopBatchLine, rangeText, plainAmount } from '@/lib/batchLines';

interface Category {
  id: string;
  name: string;
  branch: string;
  created_at: string;
}

interface Brand {
  id: string;
  name: string;
  created_at: string;
}

const ProductsPage: React.FC = () => {
  const router = useRouter();
  const { showToast } = useToast();

  // User role state for role-based access control
  const [userRole, setUserRole] = useState<string | null>(null);
  const [roleLoading, setRoleLoading] = useState(true);

  // Generate unique barcode by calling backend API (production-ready approach)
  // Backend uses sequential auto-increment: 690000000, 690000001, etc.
  // Barcode shown when the form opened: if untouched and someone else saves it first, the
  // backend gives the next free one at save (and says so)
  const lastGeneratedBarcode = useRef('');
  const generateBarcode = async (): Promise<string> => {
    const response = await fetch('/api/products/generatebarcode', {
      method: 'GET',
      credentials: 'include',
    });
    if (!response.ok) {
      throw new Error('Failed to generate barcode');
    }
    const data = await response.json();
    lastGeneratedBarcode.current = data.barcode;
    return data.barcode;
  };

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false); // Prevent duplicate submissions
  const [editingId, setEditingId] = useState<string | null>(null); // Track which product is being edited
  const [deletingId, setDeletingId] = useState<string | null>(null); // Track which product is being deleted
  const [openingForm, setOpeningForm] = useState(false); // Track form opening state
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  // Rows with batches open on click to their Old Stock + batch lines (this branch's stock)
  const { lines: openLines, toggle: toggleBatches } = useBatchLines<ShopBatchLine>((message) => showToast(message, 'error'), shopLinesUrl);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize] = useState(8);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPagesFromApi, setTotalPagesFromApi] = useState(0);

  // Calculate totalPages
  const totalPages = totalPagesFromApi;

  // Form state - barcode will be set when form is shown
  const [formData, setFormData] = useState({
    name: '',
    unit_price: 0,
    cost_price: 0,
    barcode: '',
    discount: 0,
    limited_qty: 0,
    category: '',
    branch: '',
    brand_action: '',
    sku: '',
    desc: '',
    attributes: ''
  });
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>('');
  
  // Image modal state
  const [showImageModal, setShowImageModal] = useState(false);
  const [modalImages, setModalImages] = useState<string[]>([]);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);

  // Branch options: the branch this user is logged into
  const currentBranch = useBranch();
  const branchOptions = currentBranch ? [currentBranch.name] : [];

  // Fetch products
  const { start, loadedOnce } = useLatestRequest();
  const fetchProducts = async () => {
    const req = start();
    try {
      setLoading(true);

      const response = await productsApi.getProducts(currentPage, pageSize, searchTerm || undefined);
      if (!req.isLatest()) return; // a newer search started: its answer wins

      setProducts(response.data);
      setTotalItems(response.total);
      setTotalPagesFromApi(response.totalPages);
    } catch (error: any) {
      if (!req.isLatest()) return;
      console.error('Error fetching products:', error);

      // Handle different error types
      if (error?.response?.data?.type === 'TIMEOUT' || error?.response?.status === 504) {
        showToast('Request timeout. Please try again.', 'error');
      } else if (error?.response?.status === 500) {
        const errorMsg = error?.response?.data?.error || 'Internal server error';
        showToast(`Server error: ${errorMsg}`, 'error');
      } else if (error?.response?.status === 401 || error?.response?.status === 403) {
        showToast('Session expired. Please login again.', 'error');
        setTimeout(() => router.push('/login'), 2000);
      } else {
        const errorMsg = error?.response?.data?.error || 'Failed to fetch products';
        showToast(errorMsg, 'error');
      }
    } finally {
      if (req.isLatest()) setLoading(false);
      req.finish();
    }
  };

  // Fetch categories - get ALL categories (no pagination for dropdown)
  const fetchCategories = async () => {
    try {
      // Fetch with large limit to get all categories for dropdown
      const response = await fetch('/api/category/?page=1&limit=1000', {
        method: 'GET',
        credentials: 'include',
      });

      if (response.ok) {
        const data = await response.json();
        // Handle paginated response format: { data: [...], page, limit, total, totalPages }
        const categoryList = data?.data || data?.categories || (Array.isArray(data) ? data : []);
        setCategories(categoryList);
      }
    } catch (error) {
      console.error('Error fetching categories:', error);
    }
  };

  // Fetch brands - get ALL brands (no pagination for dropdown)
  const fetchBrands = async () => {
    try {
      // Fetch with large limit to get all brands for dropdown
      const response = await fetch('/api/brand/?page=1&limit=1000', {
        method: 'GET',
        credentials: 'include',
      });

      if (response.ok) {
        const data = await response.json();
        // Handle paginated response format: { data: [...], page, limit, total, totalPages }
        const brandList = data?.data || data?.brands || (Array.isArray(data) ? data : []);
        setBrands(brandList);
      }
    } catch (error) {
      console.error('Error fetching brands:', error);
    }
  };

  // Fetch data on mount
  useEffect(() => {
    // Fetch user role for role-based access control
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

    // Role and dropdown lists once on open (not again on every search / page change)
    fetchUserRole();
    fetchCategories();
    fetchBrands();
  }, []);

  useEffect(() => {
    fetchProducts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, searchTerm]);

  // Handle form input changes
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? (e.target as HTMLInputElement).checked :
              type === 'number' ? Number(value) : value
    }));
  };

  // Pick an image: local preview only. Upload happens on Save (like Cash Deposits),
  // so Cancel / a failed save leaves nothing behind on Cloudinary.
  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Please select an image file', 'error');
      return;
    }
    if (imagePreview.startsWith('blob:')) URL.revokeObjectURL(imagePreview);
    setSelectedImage(file);
    setImagePreview(URL.createObjectURL(file));
  };

  // Remove image from the form only; the old Cloudinary image is deleted after Save
  const handleDeleteImage = () => {
    if (imagePreview.startsWith('blob:')) URL.revokeObjectURL(imagePreview);
    setSelectedImage(null);
    setImagePreview('');
    setFormData(prev => ({ ...prev, attributes: '' }));
  };

  // Reset form
  const resetForm = async () => {
    const newBarcode = await generateBarcode();
    setFormData({
      name: '',
      unit_price: 0,
      cost_price: 0,
      barcode: newBarcode, // Generate new barcode on form reset
      discount: 0,
      limited_qty: 0,
      category: '',
      branch: '',
      brand_action: '',
      sku: '',
      desc: '',
      attributes: ''
    });
    setEditingProduct(null);
    setShowAddForm(false);
    setSelectedImage(null);
    setImagePreview('');
  };

  // Close form without resetting (for cancel button)
  const closeForm = () => {
    // Drop a picked-but-unsaved image so it can't be saved onto the next product
    if (imagePreview.startsWith('blob:')) URL.revokeObjectURL(imagePreview);
    setSelectedImage(null);
    setImagePreview('');
    setShowAddForm(false);
    setEditingProduct(null);
  };

  // Generate SKU
  const generateSKU = (name: string): string => {
    const prefix = name.substring(0, 3).toUpperCase();
    const timestamp = Date.now().toString().substring(5);
    return `${prefix}-${timestamp}`;
  };

  // Submit form
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Prevent duplicate submissions
    if (submitting) return;
    
    setSubmitting(true);

    // Image currently saved on the product (edit only); deleted after a successful save if replaced/removed
    const oldImageUrl = editingProduct?.pro_image?.startsWith('http') ? editingProduct.pro_image : '';
    let uploadedUrl = '';

    try {
      let imageUrl = formData.attributes;

      // Upload the picked image now, on Save
      if (selectedImage) {
        try {
          uploadedUrl = (await productsApi.uploadImage(selectedImage)).url;
        } catch (error) {
          console.error('Image upload error:', error);
          showToast('Failed to upload image', 'error');
          setSubmitting(false);
          return;
        }
        imageUrl = uploadedUrl;
      }

      // Only send fields that exist in ProductCreate model
      const basePayload = {
        sku: formData.sku || `SKU-${Date.now()}`, // Generate SKU if not provided
        name: formData.name,
        unit_price: Number(formData.unit_price),
        cost_price: Number(formData.cost_price),
        attributes: imageUrl,
        barcode: formData.barcode,
        discount: Number(formData.discount),
        category: formData.category,
        branch: formData.branch,
        limited_qty: Number(formData.limited_qty),
        brand_action: formData.brand_action
      };

      if (editingProduct) {
        // Do NOT include stock_level in update — stock is managed via stock-in/out
        await productsApi.updateProduct(editingProduct.pro_id, basePayload);
        Swal.fire({
          title: 'Updated!',
          text: 'Product has been updated successfully.',
          icon: 'success',
          timer: 2000,
          timerProgressBar: true,
          showConfirmButton: false
        });
      } else {
        // Also created (stock 0, same barcode) in the other branch; a failed copy comes back as a warning
        const created = await productsApi.createProduct({
          ...basePayload, stock_level: 0, barcode_auto: formData.barcode === lastGeneratedBarcode.current,
        } as any) as { branch_warnings?: string[]; barcode?: string; barcode_changed_from?: string | null };
        if (created?.barcode_changed_from) {
          await Swal.fire({
            title: 'Barcode changed',
            text: `Barcode ${created.barcode_changed_from} was just saved by someone else. This product's barcode is ${created.barcode}.`,
            icon: 'info',
          });
        }
        const branchWarnings = created?.branch_warnings ?? [];
        if (branchWarnings.length) {
          Swal.fire({
            title: 'Created here only',
            text: `${branchWarnings.join(' ')} - it will be added there by the next product sync.`,
            icon: 'warning',
          });
        } else {
          Swal.fire({
            title: 'Created!',
            text: 'Product has been created successfully.',
            icon: 'success',
            timer: 2000,
            timerProgressBar: true,
            showConfirmButton: false
          });
        }
      }

      uploadedUrl = ''; // Saved: keep it even if the refresh below fails

      // Old image replaced or removed: delete it from Cloudinary only now that the save worked
      if (oldImageUrl && oldImageUrl !== imageUrl) {
        productsApi.deleteImage(oldImageUrl).catch((error) => console.error('Error deleting old image:', error));
      }

      // Clear cache and refresh products
      productsApi.clearCache();
      await fetchProducts();
      await resetForm();
      setSubmitting(false);
    } catch (error: any) {
      // Save failed: remove the image just uploaded so it isn't left on Cloudinary
      if (uploadedUrl) {
        productsApi.deleteImage(uploadedUrl).catch((err) => console.error('Error deleting uploaded image:', err));
      }

      // Extract error message from response
      let errorMessage = 'Failed to save product';
      
      // Backend returns error in different formats, check all possibilities
      if (error?.response?.data?.detail?.error?.message) {
        // Format: { detail: { error: { message: "..." } } }
        errorMessage = error.response.data.detail.error.message;
      } else if (error?.response?.data?.detail?.message) {
        // Format: { detail: { message: "..." } }
        errorMessage = error.response.data.detail.message;
      } else if (error?.response?.data?.detail) {
        // Format: { detail: "..." } (string)
        errorMessage = error.response.data.detail;
      } else if (error?.response?.data?.error) {
        // Format: { error: "..." }
        errorMessage = error.response.data.error;
      } else if (error?.response?.data?.message) {
        // Format: { message: "..." }
        errorMessage = error.response.data.message;
      }
      
      showToast(errorMessage, 'error');
      setSubmitting(false);
    }
  };

  // Edit product - fetch full details including image
  const handleEdit = async (product: Product) => {
    setEditingId(product.pro_id);
    try {
      // Fetch full product details from backend (includes image data)
      const fullProduct = await productsApi.getProductById(product.pro_id);

      setEditingProduct(fullProduct);
      if (imagePreview.startsWith('blob:')) URL.revokeObjectURL(imagePreview);
      setSelectedImage(null);
      setFormData({
        name: fullProduct.pro_name,
        unit_price: fullProduct.pro_price,
        cost_price: fullProduct.pro_cost,
        barcode: fullProduct.pro_barcode,
        discount: fullProduct.pro_dis,
        limited_qty: fullProduct.limitedquan,
        category: fullProduct.cat_id_fk,
        branch: fullProduct.branch,
        brand_action: fullProduct.brand,
        sku: '',
        desc: '',
        attributes: fullProduct.pro_image
      });
      // Set image preview if exists, otherwise clear it
      if (fullProduct.pro_image && fullProduct.pro_image.startsWith('http')) {
        setImagePreview(fullProduct.pro_image);
      } else {
        setImagePreview('');  // Clear previous image
      }
      setShowAddForm(true);

      // Auto-scroll to top smoothly to show the edit form
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      console.error('Error fetching product details:', error);
      showToast('Failed to load product details', 'error');
    } finally {
      setEditingId(null);
    }
  };

  // Delete product


  const handleDelete = async (id: string) => {
    const result = await Swal.fire({
      title: 'Are you sure?',
      text: "You won't be able to revert this!",
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#3085d6',
      confirmButtonText: 'Yes, delete it!',
      cancelButtonText: 'Cancel'
    });

    if (result.isConfirmed) {
      setDeletingId(id);
      try {
        await productsApi.deleteProduct(id);

        // Clear cache to fetch fresh data
        productsApi.clearCache();

        // Refresh product list from backend
        await fetchProducts();

        setDeletingId(null);
        Swal.fire({
          title: 'Deleted!',
          text: 'Product has been deleted.',
          icon: 'success',
          timer: 2000,
          timerProgressBar: true,
          showConfirmButton: false
        });
      } catch (error) {
        console.error('Error deleting product:', error);
        setDeletingId(null);
        showToast('Failed to delete product', 'error');
      }
    }
  };

  // Handle page change
  const handlePageChange = (page: number) => {
    setCurrentPage(page);
  };

  return (
    <div className="p-2 py-5">
      <PageHeader title="View Product" />

      {/* Controls Section */}
      <div className="flex flex-col sm:flex-row justify-between items-start gap-4 mb-6">
        {/* Action Buttons - desktop pe left, mobile pe upar */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={async () => {
              if (!showAddForm && !openingForm) {
                // Opening form - generate new barcode from backend API
                setOpeningForm(true);
                try {
                  const newBarcode = await generateBarcode();
                  setFormData({
                    name: '',
                    unit_price: 0,
                    cost_price: 0,
                    barcode: newBarcode,
                    discount: 0,
                    limited_qty: 0,
                    category: '',
                    branch: '',
                    brand_action: '',
                    sku: '',
                    desc: '',
                    attributes: ''
                  });
                  setEditingProduct(null);
                  setShowAddForm(true);
                  setSelectedImage(null);
                  setImagePreview('');
                } catch (error) {
                  showToast('Failed to generate barcode. Please try again.', 'error');
                } finally {
                  setOpeningForm(false);
                }
              } else {
                // Closing form
                setShowAddForm(false);
              }
            }}
            disabled={openingForm}
            className={`regal-btn bg-regal-yellow text-regal-black whitespace-nowrap ${
              openingForm ? 'opacity-50 cursor-not-allowed' : ''
            }`}
          >
            {openingForm ? (
              <span className="flex items-center gap-2">
                <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                Loading...
              </span>
            ) : (
              showAddForm ? 'Cancel' : '+ Add Product'
            )}
          </button>

          <button
            onClick={() => router.push('/category')}
            className="regal-btn bg-regal-yellow text-regal-black whitespace-nowrap"
          >
            Category
          </button>

          <button
            onClick={() => router.push('/brand')}
            className="regal-btn bg-regal-yellow text-regal-black whitespace-nowrap"
          >
            Brand
          </button>
        </div>

        {/* Search bar - desktop pe right, mobile pe niche */}
        <SearchBox
          value={searchTerm}
          onChange={setSearchTerm}
          resetPage={() => setCurrentPage(1)}
          id="searchInput"
          placeholder="Search by name or barcode..."
          boxClassName="relative flex-1"
          clearWrapperClassName="flex gap-2 w-full sm:w-auto"
        />
      </div>

      {/* Add/Edit Form */}
      {showAddForm && (
        <div className="border-0 p-0 mb-6 transition-all duration-300">
          <h3 className="text-lg font-semibold mb-4">
            {editingProduct ? 'Edit Product' : 'Add New Product'}
          </h3>
          <form onSubmit={handleSubmit}>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1">Product Name *</label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleInputChange}
                  className="regal-input w-full"
                  placeholder="Enter product name"
                  required
                />
              </div>
              
              <div>
                <label className="block text-sm font-medium mb-1">Price *</label>
                <input
                  type="number"
                  name="unit_price"
                  value={formData.unit_price || ''}
                  onChange={handleInputChange}
                  className="regal-input w-full"
                  placeholder="Enter price"
                  step="1"
                  min="0"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Cost *</label>
                <input
                  type="number"
                  name="cost_price"
                  value={formData.cost_price || ''}
                  onChange={handleInputChange}
                  className="regal-input w-full"
                  placeholder="Enter cost"
                  step="1"
                  min="0"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">
                  Barcode
                  <span className="text-xs text-gray-500 ml-2">(Auto-generated, editable)</span>
                </label>
                <input
                  type="text"
                  name="barcode"
                  value={formData.barcode}
                  onChange={(e) => setFormData(prev => ({ ...prev, barcode: e.target.value.trim() }))}
                  className="regal-input w-full font-mono"
                  placeholder="Auto-generated barcode"
                  maxLength={50}
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Discount (%)</label>
                <input
                  type="number"
                  name="discount"
                  value={formData.discount}
                  onChange={handleInputChange}
                  className="regal-input w-full"
                  placeholder="Enter discount"
                  step="0.01"
                  min="0"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Limited Quantity *</label>
                <input
                  type="number"
                  name="limited_qty"
                  value={formData.limited_qty || ''}
                  onChange={handleInputChange}
                  className="regal-input w-full"
                  placeholder="Enter limited quantity"
                  step="1"
                  min="0"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Select Branch *</label>
                <select
                  name="branch"
                  value={formData.branch}
                  onChange={handleInputChange}
                  className="regal-input w-full"
                  required
                >
                  <option value="">Select Branch</option>
                  {branchOptions.map(branch => (
                    <option key={branch} value={branch}>{branch}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Select Category *</label>
                <select
                  name="category"
                  value={formData.category}
                  onChange={handleInputChange}
                  className="regal-input w-full"
                  required
                >
                  <option value="">Select Category</option>
                  {categories.map(cat => (
                    <option key={cat.id} value={cat.name}>{cat.name}</option>
                  ))}
                </select>
              </div>
              
              <div>
                <label className="block text-sm font-medium mb-1">Select Brand *</label>
                <select
                  name="brand_action"
                  value={formData.brand_action}
                  onChange={handleInputChange}
                  className="regal-input w-full"
                  required
                >
                  <option value="">Select Brand</option>
                  {brands.map(brand => (
                    <option key={brand.id} value={brand.name}>{brand.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Product Image</label>
                <div className="flex items-start gap-2">
                  {/* Image Preview with View/Delete Buttons */}
                  {imagePreview && (
                    <div className="flex items-center gap-2">
                      <div className="relative group">
                        {/* Original image (no Cloudinary optimizer), like cash deposit slips */}
                        <img
                          src={imagePreview}
                          alt="Product preview"
                          className="h-32 w-32 object-cover rounded-lg border-2 border-gray-200 hover:border-regal-yellow transition-colors cursor-pointer"
                        />
                        {/* View Button */}
                        <button
                          type="button"
                          onClick={() => {
                            setModalImages([imagePreview]);
                            setCurrentImageIndex(0);
                            setShowImageModal(true);
                          }}
                          className="absolute top-1 right-1 bg-blue-500 hover:bg-blue-600 text-white rounded-full p-1.5 shadow-lg opacity-0 group-hover:opacity-100 transition-opacity"
                          title="View image"
                        >
                          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v3m0 0v3m0-3h3m-3 0H7" />
                          </svg>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={handleDeleteImage}
                        disabled={submitting}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-red-500 hover:bg-red-600 text-white text-sm font-medium rounded-md shadow-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Delete image"
                      >
                        <span>Delete Image</span>
                      </button>
                    </div>
                  )}

                  {/* Choose File Input (shown when no image) */}
                  {!imagePreview && (
                    <input
                      type="file"
                      name="product_image"
                      accept="image/*"
                      onChange={handleImageChange}
                      className="w-full my-2"
                    />
                  )}
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={submitting}
                className={`regal-btn bg-regal-yellow text-regal-black ${submitting ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                {submitting ? (
                  <span className="flex items-center gap-2">
                    <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    {editingProduct ? 'Updating...' : 'Adding...'}
                  </span>
                ) : (
                  editingProduct ? 'Update Product' : 'Add Product'
                )}
              </button>

              <button
                type="button"
                onClick={closeForm}
                disabled={submitting}
                className={`regal-btn bg-gray-300 text-black ${submitting ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                Close
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Products Table */}
      <div className="border-0 p-0">
        {loading && !loadedOnce ? (
          <div className="text-center py-4">
            <div className="animate-pulse">
              <div className="h-12 bg-gray-200 rounded mb-4"></div>
              <div className="h-64 bg-gray-200 rounded"></div>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed">
              <thead className="bg-gray-100 sticky top-0 z-10">
                <tr className='text-black font-semibold text-xs uppercase'>
                  <th className="px-3 py-5 text-left w-12">S.No</th>
                  <th className="px-2 py-5 text-left w-44">Name</th>
                  <th className="px-2 py-5 text-center w-40">Price</th>
                  {!roleLoading && userRole !== 'cashier' && (
                    <th className="px-2 py-5 text-center w-40">Cost</th>
                  )}
                  <th className="px-2 py-5 text-left w-32">Barcode</th>
                  <th className="px-2 py-5 text-left w-24">Discount</th>
                  <th className="px-2 py-5 w-20">Stock</th>
                  <th className="px-2 py-5 text-center whitespace-nowrap w-32">Limited Qty</th>
                  <th className="px-2 py-5 text-left w-40">Category</th>
                  <th className="px-2 py-5 text-center w-32">Branch</th>
                  <th className="px-2 py-5 text-left w-28">Brand</th>
                  <th className="px-2 py-5 text-center w-32">Actions</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {products.map((product, index) => (
                  <React.Fragment key={product.pro_id}>
                  <tr
                    onClick={() => product.batch_count && toggleBatches(product.pro_id)}
                    className={`text-sm text-gray-900 ${product.batch_count ? 'cursor-pointer' : ''} ${product.pro_id in openLines ? 'bg-yellow-50' : 'hover:bg-gray-50'}`}
                  >
                    <td className={`px-3 py-4 text-sm text-gray-900 whitespace-nowrap ${product.pro_id in openLines ? 'border-l-4 border-regal-yellow' : ''}`}>{((currentPage - 1) * pageSize) + index + 1}</td>
                    <td className="px-3 py-4">
                      {product.pro_name}
                      {!!product.batch_count && (
                        <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-yellow-100 text-regal-black whitespace-nowrap">
                          {/* Old Stock counts as a batch too (always shown, user 2026-11-07) */}
                          {product.batch_count + 1} batches {product.pro_id in openLines ? '▲' : '▼'}
                        </span>
                      )}
                    </td>
                    {/* With batches: lowest – highest of its lines (each line's own values below) */}
                    <td className="px-2 py-4 text-center whitespace-nowrap">{product.price_range ? rangeText(product.price_range, plainAmount) : plainAmount(product.pro_price)}</td>
                    {!roleLoading && userRole !== 'cashier' && (
                      <td className="px-2 py-4 text-center whitespace-nowrap">{product.cost_range ? rangeText(product.cost_range, plainAmount) : plainAmount(product.pro_cost)}</td>
                    )}
                    <td className="px-2 py-4 whitespace-nowrap">{product.pro_barcode || 'N/A'}</td>
                    <td className="px-2 py-4 text-center whitespace-nowrap">{product.pro_dis}%</td>
                    <td className="px-2 py-4 text-center whitespace-nowrap">{product.stock || 0}</td>
                    <td className="px-2 py-4 text-center whitespace-nowrap">{product.limitedquan || 0}</td>
                    <td className="px-2 py-4">{product.cat_id_fk || 'N/A'}</td>
                    <td className="px-2 py-4 text-center">{product.branch || 'N/A'}</td>
                    <td className="px-2 py-4">{product.brand || 'N/A'}</td>
                    {/* Edit / Delete don't open the batch lines */}
                    <td className="px-2 py-4 text-center" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-center items-center gap-3">
                        <button
                          onClick={() => handleEdit(product)}
                          disabled={editingId === product.pro_id || deletingId === product.pro_id}
                          className={`${
                            editingId === product.pro_id || deletingId === product.pro_id
                              ? 'text-gray-400 cursor-not-allowed'
                              : 'text-blue-600 hover:text-blue-900'
                          }`}
                        >
                          {editingId === product.pro_id ? (
                            <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg>
                          ) : (
                            'Edit'
                          )}
                        </button>
                        <button
                          onClick={() => handleDelete(product.pro_id)}
                          disabled={deletingId === product.pro_id}
                          className={`hover:text-red-900 ${
                            deletingId === product.pro_id
                              ? 'text-gray-400 cursor-not-allowed'
                              : 'text-red-600'
                          }`}
                        >
                          {deletingId === product.pro_id ? (
                            <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg>
                          ) : (
                            'Delete'
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                  {/* Batch lines under the same columns: Old Stock + each batch */}
                  {product.pro_id in openLines && openLines[product.pro_id] === null && (
                    <tr className="bg-gray-50 text-sm text-gray-500">
                      <td></td>
                      <td colSpan={11} className="px-2 py-2">Loading batches...</td>
                    </tr>
                  )}
                  {(openLines[product.pro_id] || []).map((line, lineIndex) => (
                    <tr key={line.label + (line.barcode || '')} className="bg-gray-50 text-sm text-gray-700">
                      {/* 1.1, 1.2 ... under the product's S.No; ├ / └ ties the line to the product above */}
                      <td className="px-3 py-2 text-gray-500 whitespace-nowrap border-l-4 border-regal-yellow">
                        <span className="font-mono text-gray-400 mr-1">{lineIndex === (openLines[product.pro_id] || []).length - 1 ? '└' : '├'}</span>
                        {((currentPage - 1) * pageSize) + index + 1}.{lineIndex + 1}
                      </td>
                      <td className="px-3 py-2">
                        <div>{product.pro_name}</div>
                        <span className="text-xs font-semibold text-regal-black">{line.label}</span>
                        {line.vendor_name && <span className="ml-1 text-xs text-gray-500">({line.vendor_name})</span>}
                      </td>
                      <td className="px-2 py-2 text-center whitespace-nowrap">{plainAmount(line.selling_price)}</td>
                      {!roleLoading && userRole !== 'cashier' && (
                        <td className="px-2 py-2 text-center whitespace-nowrap">{plainAmount(line.cost)}</td>
                      )}
                      <td className="px-2 py-2 font-mono text-xs whitespace-nowrap">{line.barcode || '-'}</td>
                      <td className="px-2 py-2"></td>
                      <td className="px-2 py-2 text-center font-semibold">{line.stock}</td>
                      <td className="px-2 py-2"></td>
                      <td className="px-2 py-2"></td>
                      <td className="px-2 py-2"></td>
                      <td className="px-2 py-2"></td>
                      <td className="px-2 py-2"></td>
                    </tr>
                  ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
            
            {products.length === 0 && !loading && (
              <div className="text-center py-12 text-gray-500">
                No products found.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="mt-6">
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={totalItems}
            pageSize={pageSize}
            baseUrl="/products"
            onPageChange={handlePageChange}
          />
        </div>
      )}

      {/* Image Modal */}
      {showImageModal && (
        <ImageZoomViewer
          src={modalImages[currentImageIndex]}
          alt="Product preview"
          onClose={() => setShowImageModal(false)}
        />
      )}
    </div>
  );
};

export default ProductsPage;
