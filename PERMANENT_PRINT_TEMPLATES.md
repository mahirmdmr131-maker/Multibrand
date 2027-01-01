# Permanent Automatic Print Templates

Templates are stored in PostgreSQL in `print_templates`.

Each template can be:
- Global (`printerId` empty)
- Assigned to one specific printer
- Configured for 58mm, 80mm, or A4
- Saved permanently and edited later

The automatic print agent should load the printer-specific template before printing.
Recommended lookup order:
1. Template assigned to the printer
2. Global template
3. Built-in default
