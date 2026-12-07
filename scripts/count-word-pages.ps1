param([Parameter(Mandatory=$true)][string]$DocumentPath)
$ErrorActionPreference = 'Stop'
$wordApp = $null
$wordDocument = $null
$ownedInstance = $false
try {
    $wordApp = New-Object -ComObject Word.Application
    # Never change or close an instance containing the user's documents.
    if ($wordApp.Documents.Count -ne 0) { throw 'La instancia de Word está ocupada.' }
    $ownedInstance = $true
    $wordApp.Visible = $false
    $wordApp.DisplayAlerts = 0
    $wordApp.AutomationSecurity = 3
    $wordDocument = $wordApp.Documents.Open($DocumentPath, $false, $true, $false)
    $wordDocument.Repaginate()
    $pageCount = $wordDocument.ComputeStatistics(2)
    Write-Output $pageCount
} finally {
    if ($null -ne $wordDocument) {
        $saveChanges = 0
        $wordDocument.Close([ref]$saveChanges)
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($wordDocument)
    }
    if ($null -ne $wordApp) {
        if ($ownedInstance -and $wordApp.Documents.Count -eq 0) {
            $saveChanges = 0
            $wordApp.Quit([ref]$saveChanges)
        }
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($wordApp)
    }
}
