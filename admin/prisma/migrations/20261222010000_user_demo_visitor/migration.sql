-- Spec 058: the read-only showcase visitor (masked personal data, no exports, keys or settings)
ALTER TABLE "User" ADD COLUMN     "isDemoVisitor" BOOLEAN NOT NULL DEFAULT false;
