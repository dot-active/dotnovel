-- AlterTable
ALTER TABLE "novels" ADD COLUMN     "audiobookUrl" TEXT;

-- Existing audiobook (previously hard-coded in lib/social.ts)
UPDATE "novels" SET "audiobookUrl" = 'https://www.youtube.com/watch?v=nP5riEC18qM&list=PLOC_33im1Kl8' WHERE "id" = 'cmreyuilw0000bbcop0noy97m';
