// API Client for syncing to Nandu SQL Integration Instances
import { getApiUrl } from './apiService';

class NanduSqlConnector {
  private getHeaders() {
    const token = localStorage.getItem('am_auth_token');
    return {
      'Content-Type': 'application/json',
      ...(token ? { 'Authorization': `Bearer ${token}` } : {})
    };
  }

  /**
   * Syncs a generic application entity into the Nandu SQL registry structure.
   * We cleverly map business entities (sales, products) to NPM "packages" and data updates to "versions".
   */
  async syncEntity(entityName: string, data: any) {
    // Optionally controlled by a UI toggle, default to true if Nandu SQL was provisioned
    const isEnabled = localStorage.getItem('nandu_integration_enabled') !== 'false';
    if (!isEnabled) return;

    try {
      const baseUrl = localStorage.getItem('nandu_instance_url') || getApiUrl();
      const pkgId = `pkg_${entityName}`;
      
      // 1. Ensure the entity package container exists (UPSERT via POST)
      await fetch(`${baseUrl}/api/nandu_packages`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({
          id: pkgId,
          name: `@app/${entityName}`,
          description: `Auto-synced application data for ${entityName}`,
          readme: `Registry for ${entityName} data synchronization.`
        })
      }).catch(() => null); // Ignore conflict/exists errors

      // 2. Push the data update as a new version
      // In Nandu SQL, a "version" contains the payload inside the JSONB 'repository' field
      const versionId = `ver_${entityName}_${data.id || Date.now()}`;
      const versionPayload = {
        id: versionId,
        packageId: pkgId,
        name: `@app/${entityName}`,
        version: `1.0.${Math.floor(Date.now() / 1000)}`,
        description: `Data sync for record ${data.id || 'bulk'}`,
        repository: data, // <-- The actual payload is stored here
        author: { system: 'amfood-pos' },
        keywords: `${entityName}, sync`
      };

      const res = await fetch(`${baseUrl}/api/nandu_versions`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(versionPayload)
      });
      
      if (res.ok) {
        console.log(`[Nandu SQL] Successfully synced ${entityName} data to Nandu registry.`);
      }
    } catch (error) {
      console.error(`[Nandu SQL] Failed to sync ${entityName} to Nandu instance:`, error);
    }
  }
}

export const nanduConnector = new NanduSqlConnector();
