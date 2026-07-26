"""
Quick test script to debug Excel parsing
"""
import pandas as pd

# Replace with your actual file path
file_path = r"C:\Users\Nihith Yelchuri\Downloads\Cost Model - Beef Patty.xlsx"

try:
    # Read all sheets
    excel_data = pd.read_excel(file_path, sheet_name=None, engine='openpyxl')
    
    print(f"\n=== SHEETS FOUND ===")
    for sheet_name in excel_data.keys():
        print(f"  - '{sheet_name}'")
    
    print(f"\n=== SHEET DETAILS ===")
    for sheet_name, df in excel_data.items():
        print(f"\nSheet: '{sheet_name}'")
        print(f"Rows: {len(df)}")
        print(f"Columns: {list(df.columns)}")
        print(f"First row sample:")
        if len(df) > 0:
            print(df.iloc[0].to_dict())
        print("-" * 80)

except Exception as e:
    print(f"Error: {e}")
    import traceback
    traceback.print_exc()
