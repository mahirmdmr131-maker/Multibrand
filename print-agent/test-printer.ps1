param([Parameter(Mandatory=$true)][string]$PrinterName)
"BillingAM PRINT TEST`r`n===================`r`nPrinter: $PrinterName`r`nTime: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')`r`n`r`n" | Out-Printer -Name $PrinterName
Write-Host "Test page sent to $PrinterName"
