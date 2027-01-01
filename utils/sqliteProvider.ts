/// <reference types="vite/client" />
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import sqlWasmUrl from 'sql.js/dist/sql-wasm.wasm?url';

class SQLiteProvider {
  private db: Database | null = null;
  private SQL: SqlJsStatic | null = null;
  private isInitialized = false;
  private initFailed = false;

  async init(): Promise<void> {
    if (this.isInitialized || this.initFailed) return;

    try {
      this.SQL = await initSqlJs({
        locateFile: () => sqlWasmUrl
      });
      
      // Try to load from local storage
      const savedDb = localStorage.getItem('sqlite_db_cache');
      if (savedDb) {
        const binaryString = atob(savedDb);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        this.db = new this.SQL.Database(bytes);
      } else {
        this.db = new this.SQL.Database();
      }

      this.isInitialized = true;
      this.initSchema();
    } catch {
      this.initFailed = true;
    }
  }

  private initSchema() {
    if (!this.db) return;
    // Base table for key-value document storage, allows indexing by type
    this.db.run(`
      CREATE TABLE IF NOT EXISTS local_documents (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        data TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_doc_type ON local_documents(type);
    `);
    this.saveToStorage();
  }

  saveToStorage() {
    if (!this.db) return;
    const data = this.db.export();
    let binary = '';
    const bytes = new Uint8Array(data);
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64 = btoa(binary);
    try {
      localStorage.setItem('sqlite_db_cache', base64);
    } catch (err) {
      console.warn('SQLite localStorage cache quota exceeded; relying on IndexedDB.', err);
    }
  }

  // --- Generic Document API ---
  
  async saveDocument(type: string, id: string, payload: any) {
    await this.init();
    if (!this.db) return;

    const stmt = this.db.prepare(`
      INSERT INTO local_documents (id, type, data, updated_at) 
      VALUES (?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(id) DO UPDATE SET 
        data = excluded.data, 
        updated_at = excluded.updated_at;
    `);
    
    stmt.run([id, type, JSON.stringify(payload)]);
    stmt.free();
    this.saveToStorage();
  }

  async getDocument(id: string): Promise<any | null> {
    await this.init();
    if (!this.db) return null;

    const stmt = this.db.prepare('SELECT data FROM local_documents WHERE id = ?');
    stmt.bind([id]);
    
    if (stmt.step()) {
      const row = stmt.getAsObject();
      stmt.free();
      return JSON.parse(row.data as string);
    }
    
    stmt.free();
    return null;
  }

  async getAllDocuments(type: string): Promise<any[]> {
    await this.init();
    if (!this.db) return [];

    const stmt = this.db.prepare('SELECT data FROM local_documents WHERE type = ?');
    stmt.bind([type]);
    
    const results: any[] = [];
    while (stmt.step()) {
      const row = stmt.getAsObject();
      results.push(JSON.parse(row.data as string));
    }
    
    stmt.free();
    return results;
  }

  async deleteDocument(id: string) {
    await this.init();
    if (!this.db) return;

    this.db.run('DELETE FROM local_documents WHERE id = ?', [id]);
    this.saveToStorage();
  }

  // Raw Query capability for complex analytical queries across sets
  async executeQuery(query: string, params: any[] = []): Promise<any[]> {
    await this.init();
    if (!this.db) throw new Error("DB not initialized");

    const stmt = this.db.prepare(query);
    stmt.bind(params);
    
    const results: any[] = [];
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    
    stmt.free();
    return results;
  }
}

export const sqliteProvider = new SQLiteProvider();
