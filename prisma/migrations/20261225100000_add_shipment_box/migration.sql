-- Beberapa RMA dalam satu box fisik (Issue #77)
ALTER TABLE "return_shipments" ADD COLUMN "boxId" TEXT,
ADD COLUMN "boxIndex" INTEGER,
ADD COLUMN "boxRmaCount" INTEGER;
