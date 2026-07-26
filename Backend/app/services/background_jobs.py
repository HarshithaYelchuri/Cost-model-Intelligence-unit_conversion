"""
Background Jobs Service

Handles periodic tasks like:
- Auto-expiring contracts
- Recalculating vendor risk scores
- Cleaning up old data
- Sending notifications
"""
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from datetime import date, datetime, timezone, timedelta

from app.models.contract import Contract
from app.models.vendor import Vendor
from app.models.validation import ValidationReport
from app.models.system import JobLog
from app.services.business_rules import business_rules


class BackgroundJobService:
    """Manages background jobs and scheduled tasks."""

    async def run_contract_expiration_job(self, db: AsyncSession) -> dict:
        """
        Job: Auto-expire contracts past their end_date.
        
        Runs daily to mark expired contracts.
        """
        job_log = JobLog(
            type="sync",
            name="Contract Expiration Check",
            status="running",
            start_time=datetime.now(timezone.utc),
        )
        db.add(job_log)
        await db.flush()

        try:
            expired_count = await business_rules.auto_expire_contracts(db)
            
            job_log.status = "completed"
            job_log.end_time = datetime.now(timezone.utc)
            job_log.duration_seconds = int((job_log.end_time - job_log.start_time).total_seconds())
            job_log.duration_display = f"{job_log.duration_seconds}s"
            job_log.metadata_ = {"summary": f"Expired {expired_count} contracts"}
            
            await db.commit()
            
            return {
                "success": True,
                "expired_count": expired_count,
                "job_id": str(job_log.id),
            }
        
        except Exception as e:
            job_log.status = "failed"
            job_log.end_time = datetime.now(timezone.utc)
            job_log.error_message = str(e)
            await db.commit()
            
            return {
                "success": False,
                "error": str(e),
                "job_id": str(job_log.id),
            }

    async def run_vendor_risk_recalculation_job(self, db: AsyncSession) -> dict:
        """
        Job: Recalculate vendor risk scores based on recent validation reports.
        
        Runs weekly to update risk scores.
        """
        job_log = JobLog(
            type="sync",
            name="Vendor Risk Score Recalculation",
            status="running",
            start_time=datetime.now(timezone.utc),
        )
        db.add(job_log)
        await db.flush()

        try:
            # Get all active vendors
            vendors_result = await db.execute(
                select(Vendor).where(Vendor.status == "Active")
            )
            vendors = vendors_result.scalars().all()
            
            updated_count = 0
            for vendor in vendors:
                # Get recent validation reports for this vendor
                reports_result = await db.execute(
                    select(ValidationReport)
                    .where(
                        ValidationReport.vendor_name == vendor.name,
                        ValidationReport.created_at >= datetime.now(timezone.utc) - timedelta(days=90)
                    )
                )
                reports = reports_result.scalars().all()
                
                if not reports:
                    continue
                
                # Calculate average validation score
                avg_score = sum(r.overall_score or 0 for r in reports) / len(reports)
                total_discrepancies = sum(r.discrepancies for r in reports)
                
                # Risk score = 100 - avg_validation_score + (discrepancies * 2)
                new_risk_score = min(100, max(0, int(100 - avg_score + (total_discrepancies * 2))))
                
                if vendor.risk_score != new_risk_score:
                    vendor.risk_score = new_risk_score
                    updated_count += 1
            
            job_log.status = "completed"
            job_log.end_time = datetime.now(timezone.utc)
            job_log.duration_seconds = int((job_log.end_time - job_log.start_time).total_seconds())
            job_log.duration_display = f"{job_log.duration_seconds}s"
            job_log.metadata_ = {"summary": f"Updated {updated_count} vendor risk scores"}
            
            await db.commit()
            
            return {
                "success": True,
                "updated_count": updated_count,
                "job_id": str(job_log.id),
            }
        
        except Exception as e:
            job_log.status = "failed"
            job_log.end_time = datetime.now(timezone.utc)
            job_log.error_message = str(e)
            await db.commit()
            
            return {
                "success": False,
                "error": str(e),
                "job_id": str(job_log.id),
            }

    async def run_contract_renewal_notifications(self, db: AsyncSession) -> dict:
        """
        Job: Send notifications for contracts approaching renewal.
        
        Runs daily to notify users of contracts expiring in 30/60/90 days.
        """
        from app.models.activity import Notification
        
        job_log = JobLog(
            type="sync",
            name="Contract Renewal Notifications",
            status="running",
            start_time=datetime.now(timezone.utc),
        )
        db.add(job_log)
        await db.flush()

        try:
            today = date.today()
            notification_windows = [30, 60, 90]  # days before expiration
            
            notifications_created = 0
            
            for days in notification_windows:
                target_date = today + timedelta(days=days)
                
                # Find contracts expiring on target date
                contracts_result = await db.execute(
                    select(Contract).where(
                        Contract.end_date == target_date,
                        Contract.status == "Active"
                    )
                )
                contracts = contracts_result.scalars().all()
                
                for contract in contracts:
                    # Create notification for contract uploader
                    if contract.uploaded_by:
                        notification = Notification(
                            user_id=contract.uploaded_by,
                            type="warning",
                            title=f"Contract Expiring in {days} Days",
                            message=f"Contract '{contract.title}' with {contract.vendor_name} expires on {contract.end_date}",
                            entity_type="contract",
                            entity_id=contract.id,
                            path=f"/contracts/{contract.id}",
                        )
                        db.add(notification)
                        notifications_created += 1
            
            job_log.status = "completed"
            job_log.end_time = datetime.now(timezone.utc)
            job_log.duration_seconds = int((job_log.end_time - job_log.start_time).total_seconds())
            job_log.duration_display = f"{job_log.duration_seconds}s"
            job_log.metadata_ = {"summary": f"Created {notifications_created} renewal notifications"}
            
            await db.commit()
            
            return {
                "success": True,
                "notifications_created": notifications_created,
                "job_id": str(job_log.id),
            }
        
        except Exception as e:
            job_log.status = "failed"
            job_log.end_time = datetime.now(timezone.utc)
            job_log.error_message = str(e)
            await db.commit()
            
            return {
                "success": False,
                "error": str(e),
                "job_id": str(job_log.id),
            }


# Singleton instance
background_jobs = BackgroundJobService()
