-- Satu AWB bisa membawa beberapa RMA (Issue #77). Index biasa pada trackingNumber tetap ada.
DROP INDEX "master_rma_orders_trackingNumber_key";
