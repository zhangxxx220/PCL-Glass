; PCL-Glass 安装版脚本（NSIS 3）。Linux / macOS 上：makensis -INPUTCHARSET UTF8 installer.nsi
; 构建前把 PCL-Glass-1.8.0-win64.zip 解到 build/app/

Unicode true
!include "MUI2.nsh"

!define APPNAME     "PCL-Glass"
!define APPNAME_CN  "PCL 玻璃液态"
!define APPVERSION  "1.8.0"
!define APPEXE      "PCL玻璃液态.exe"
!define REGKEY      "Software\Microsoft\Windows\CurrentVersion\Uninstall\PCLGlass"

Name "${APPNAME_CN}"
OutFile "PCL-Glass-${APPVERSION}-Setup.exe"
InstallDir "$PROGRAMFILES64\${APPNAME}"
InstallDirRegKey HKLM "${REGKEY}" "InstallLocation"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
SetCompressorDictSize 32
BrandingText "${APPNAME_CN} ${APPVERSION}"

!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APPEXE}"
!define MUI_FINISHPAGE_RUN_TEXT "立即启动 ${APPNAME_CN}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

Section "安装 ${APPNAME_CN}" SecMain
  SetOutPath "$INSTDIR"
  File /r "app/*"

  CreateShortCut "$DESKTOP\${APPNAME_CN}.lnk" "$INSTDIR\${APPEXE}" "" "$INSTDIR\${APPEXE}" 0
  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortCut "$SMPROGRAMS\${APPNAME}\${APPNAME_CN}.lnk" "$INSTDIR\${APPEXE}" "" "$INSTDIR\${APPEXE}" 0
  CreateShortCut "$SMPROGRAMS\${APPNAME}\卸载 ${APPNAME_CN}.lnk" "$INSTDIR\Uninstall.exe"

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  WriteRegStr HKLM "${REGKEY}" "DisplayName" "${APPNAME_CN}"
  WriteRegStr HKLM "${REGKEY}" "DisplayVersion" "${APPVERSION}"
  WriteRegStr HKLM "${REGKEY}" "Publisher" "PCL-Glass contributors"
  WriteRegStr HKLM "${REGKEY}" "DisplayIcon" "$INSTDIR\${APPEXE}"
  WriteRegStr HKLM "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${REGKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKLM "${REGKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKLM "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKLM "${REGKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\${APPNAME_CN}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}\${APPNAME_CN}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}\卸载 ${APPNAME_CN}.lnk"
  RMDir "$SMPROGRAMS\${APPNAME}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKLM "${REGKEY}"
SectionEnd
