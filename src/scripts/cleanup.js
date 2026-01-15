/**
 * Manual cleanup script
 * Run with: npm run clean
 */
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

const DIRS_TO_CLEAN = ['temp', 'output'];

const formatSize = (bytes) => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

const getDirectorySize = async (dirPath) => {
  let totalSize = 0;
  
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      
      if (entry.isDirectory()) {
        totalSize += await getDirectorySize(fullPath);
      } else {
        const stats = await fs.stat(fullPath);
        totalSize += stats.size;
      }
    }
  } catch (error) {
    // Ignore errors
  }
  
  return totalSize;
};

const cleanDirectory = async (dirPath) => {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    let deletedCount = 0;
    let deletedSize = 0;
    
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      
      try {
        if (entry.isDirectory()) {
          const size = await getDirectorySize(fullPath);
          await fs.rm(fullPath, { recursive: true, force: true });
          deletedSize += size;
        } else {
          const stats = await fs.stat(fullPath);
          await fs.unlink(fullPath);
          deletedSize += stats.size;
        }
        deletedCount++;
      } catch (error) {
        console.error(`  Failed to delete ${entry.name}: ${error.message}`);
      }
    }
    
    return { deletedCount, deletedSize };
  } catch (error) {
    return { deletedCount: 0, deletedSize: 0 };
  }
};

const main = async () => {
  console.log('');
  console.log('╔═══════════════════════════════════════════╗');
  console.log('║     VIF Cleanup Script                    ║');
  console.log('╚═══════════════════════════════════════════╝');
  console.log('');
  
  let totalDeleted = 0;
  let totalSize = 0;
  
  for (const dir of DIRS_TO_CLEAN) {
    const dirPath = path.join(ROOT_DIR, dir);
    console.log(`Cleaning ${dir}/...`);
    
    const before = await getDirectorySize(dirPath);
    const { deletedCount, deletedSize } = await cleanDirectory(dirPath);
    
    if (deletedCount > 0) {
      console.log(`  ✓ Deleted ${deletedCount} items (${formatSize(deletedSize)})`);
      totalDeleted += deletedCount;
      totalSize += deletedSize;
    } else {
      console.log('  ✓ Already clean');
    }
  }
  
  console.log('');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`Total: ${totalDeleted} items deleted, ${formatSize(totalSize)} freed`);
  console.log('');
};

main().catch(console.error);
